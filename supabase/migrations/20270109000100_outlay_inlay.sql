-- Outlay and inlay. Outlay: what Connex pays for the client, billed back at cost without VAT (the cost lines the client refunds).
-- Inlay: our own fees, with VAT. On the outlay we pay beforehand comes a disbursement fee, a percentage agreed with each client.

insert into public.settings (key, value, description) values
  ('billing', '{"vat_pct": 20, "disbursement_min_pct": 5, "disbursement_max_pct": 7}', 'VAT on our own fees, and the lowest and highest disbursement fee a client can agree to.')
on conflict (key) do nothing;

-- ── 1. The disbursement fee of a client ───────────────────────────────────
alter table public.customers add column disbursement_pct numeric(5,2) check (disbursement_pct > 0 and disbursement_pct <= 100);
comment on column public.customers.disbursement_pct is 'Our fee for paying costs beforehand, as a % of the outlay. Empty: none agreed';

create or replace function public.field_customers(p_id uuid default null)
returns setof public.customers language sql stable security definer rows 1 set search_path = '' as $$
  select (jsonb_populate_record(c, '{"rate_card":{},"credit_terms_days":0,"credit_agreed_days":0,"notes":null,"disbursement_pct":null}')).*
    from public.customers c
   where (select public.current_role_name()::text = 'Field Clerk') and (p_id is null or c.id = p_id)
$$;

create function private.disbursement_rule()
returns trigger language plpgsql security definer set search_path = '' as $$
declare b jsonb; v_role text := public.current_role_name()::text;
begin
  if new.disbursement_pct is not distinct from (case when tg_op = 'UPDATE' then old.disbursement_pct end) or auth.uid() is null then return new; end if;
  if v_role is null or v_role not in ('Finance', 'Operations Manager', 'Managing Director', 'Admin') then
    raise exception 'Only finance or a manager can change the disbursement fee of a client';
  end if;
  select value into b from public.settings where key = 'billing';
  if new.disbursement_pct not between (b ->> 'disbursement_min_pct')::numeric and (b ->> 'disbursement_max_pct')::numeric then
    raise exception 'The disbursement fee must be from % to % percent', b ->> 'disbursement_min_pct', b ->> 'disbursement_max_pct';
  end if;
  return new;
end $$;
create trigger d_disbursement_rule before insert or update on public.customers for each row execute function private.disbursement_rule();

-- ── 2. The fees of a file ─────────────────────────────────────────────────
alter table public.shipments
  add column fee_lines jsonb,
  add column disbursement_fee numeric(14,2);
comment on column public.shipments.fee_lines is 'Our fees one by one, without VAT: [{"n": name, "a": amount}]. Their sum is quoted_amount';
comment on column public.shipments.disbursement_fee is 'Worked out by the database: the % of the client on the outlay booked so far, in the currency of the file';

-- A Field Clerk sees no amounts, so not these either.
create or replace function public.field_files(p_id uuid default null)
returns setof public.shipments language sql stable security definer rows 1 set search_path = '' as $$
  select (jsonb_populate_record(s, '{"quoted_amount":null,"estimated_cost":null,"actual_cost":null,"invoiced_amount":null,"margin":null,"cif_value":null,"fee_lines":null,"disbursement_fee":null}')).*
    from public.shipments s
   where (select public.current_role_name()::text = 'Field Clerk') and (p_id is null or s.id = p_id)
$$;

-- Runs before the limit on a discount, so the sum of the fees is checked like a quote typed by hand.
create function private.fee_lines()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_sum numeric; l jsonb;
begin
  if auth.uid() is not null and pg_trigger_depth() = 1 then
    new.disbursement_fee := case when tg_op = 'UPDATE' then old.disbursement_fee end;
  end if;
  if new.fee_lines is null then return new; end if;
  if jsonb_typeof(new.fee_lines) <> 'array' or jsonb_array_length(new.fee_lines) not between 1 and 20 then raise exception 'Enter at least one fee'; end if;
  for l in select value from jsonb_array_elements(new.fee_lines) loop
    if jsonb_typeof(l) <> 'object' or jsonb_typeof(l -> 'a') is distinct from 'number' or (l ->> 'a')::numeric <= 0 then raise exception 'Every fee needs an amount above zero'; end if;
    if jsonb_typeof(l -> 'n') is distinct from 'string' or length(trim(l ->> 'n')) not between 1 and 80 then raise exception 'Every fee needs a name'; end if;
  end loop;
  select round(sum((value ->> 'a')::numeric), 2) into v_sum from jsonb_array_elements(new.fee_lines);
  if tg_op = 'INSERT' or new.fee_lines is distinct from old.fee_lines then new.quoted_amount := v_sum;
  elsif new.quoted_amount is distinct from old.quoted_amount and new.quoted_amount is distinct from v_sum then new.fee_lines := null;  -- one amount was typed instead
  end if;
  return new;
end $$;
create trigger a1_fee_lines before insert or update on public.shipments for each row execute function private.fee_lines();

-- The revenue of a file that is not invoiced yet: our fee and the disbursement fee.
alter table public.shipments alter column margin set expression as
  (coalesce(invoiced_amount, case when quoted_amount is null then disbursement_fee else quoted_amount + coalesce(disbursement_fee, 0) end) - coalesce(actual_cost, estimated_cost));

-- ── 3. Invoices: outlay + our fee + disbursement fee + VAT ────────────────
alter table public.invoices
  add column disbursement_fee numeric(14,2) not null default 0 check (disbursement_fee >= 0),
  add column vat_pct numeric(5,2) not null default 0 check (vat_pct between 0 and 100),
  add column vat_amount numeric(14,2) not null default 0 check (vat_amount >= 0);
alter table public.invoices add constraint invoices_parts_within_amount check (refund_amount + disbursement_fee + vat_amount <= amount);
alter table public.invoices add constraint invoices_vat_is_right check (abs(vat_amount - (amount - refund_amount - vat_amount) * vat_pct / 100) <= 0.011);
comment on column public.invoices.refund_amount is 'The outlay: costs paid for the client, without VAT. What is left without the disbursement fee and the VAT is our fee';
comment on column public.invoices.vat_amount is 'VAT on our fee and the disbursement fee. Not part of our revenue';

create or replace function private.refund_rule()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status <> 'Draft' and (new.refund_amount, new.disbursement_fee, new.vat_pct, new.vat_amount) is distinct from (old.refund_amount, old.disbursement_fee, old.vat_pct, old.vat_amount) then
    raise exception 'This invoice is already issued, so its split cannot change';
  end if;
  return new;
end $$;

-- A discount is measured on our fee alone.
create or replace function private.invoice_discount(i public.invoices)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare s public.shipments; v_total numeric; v_fee numeric := i.amount - i.refund_amount - i.disbursement_fee - i.vat_amount;
begin
  -- No fee on it: the fee comes on another invoice.
  if i.refund_amount > 0 and v_fee = 0 then return null; end if;
  select * into s from public.shipments x where x.id = i.shipment_id;
  if coalesce(s.quoted_amount, 0) <= 0 then return null; end if;
  select coalesce(sum((o.amount - o.refund_amount - o.disbursement_fee - o.vat_amount) * case when o.currency = s.currency then 1 else o.fx_rate / s.fx_rate end), 0) into v_total
    from public.invoices o where o.shipment_id = i.shipment_id and o.id <> i.id and not o.archived and o.status <> 'Draft';
  v_total := v_total + case when i.currency = s.currency then v_fee else v_fee * private.low_rate(i.currency, i.fx_rate) / s.fx_rate end;
  return round((1 - v_total / s.quoted_amount) * 100, 2);
end $$;

-- ── 4. The totals of a file ───────────────────────────────────────────────
create or replace function private.file_money(p_shipment uuid, p_costs boolean, p_invoices boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.shipments; v_cost numeric; v_fee numeric; v_disb numeric; v_pct numeric;
begin
  select * into s from public.shipments x where x.id = p_shipment for no key update;
  if s.id is null then return; end if;
  v_cost := s.actual_cost; v_fee := s.invoiced_amount; v_disb := s.disbursement_fee;
  if p_costs then
    select c.disbursement_pct into v_pct from public.customers c where c.id = s.customer_id;
    select round(sum(l.v) filter (where not l.outlay), 2), nullif(round(sum(l.v) filter (where l.outlay) * v_pct / 100, 2), 0) into v_cost, v_disb
      from (select x.billable_to_customer as outlay, coalesce(x.actual_amount, x.estimated_amount, 0) * case when x.currency = s.currency then 1 else x.fx_rate / s.fx_rate end as v
              from public.cost_lines x where x.shipment_id = s.id and not x.archived) l;
  end if;
  if p_invoices then
    -- Invoices with the outlay and its disbursement fee only say nothing about our fee. VAT is not ours.
    select case when sum(i.amount - i.refund_amount - i.disbursement_fee - i.vat_amount) > 0
                then round(sum((i.amount - i.refund_amount - i.vat_amount) * case when i.currency = s.currency then 1 else i.fx_rate / s.fx_rate end), 2) end into v_fee
      from public.invoices i where i.shipment_id = s.id and not i.archived;
  end if;
  if (v_cost, v_fee, v_disb) is distinct from (s.actual_cost, s.invoiced_amount, s.disbursement_fee) then
    update public.shipments x set actual_cost = v_cost, invoiced_amount = v_fee, disbursement_fee = v_disb where x.id = s.id;
  end if;
end $$;

-- Another client on the file can mean another disbursement fee.
drop trigger r_money_to_file on public.shipments;
create trigger r_money_to_file after update of currency, fx_rate, customer_id on public.shipments for each row
  when ((old.currency, old.fx_rate, old.customer_id) is distinct from (new.currency, new.fx_rate, new.customer_id)) execute function private.money_to_file();

-- A new agreement counts for the files that are not invoiced yet.
create function private.disbursement_to_files()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.file_money(s.id, true, false) from public.shipments s
    where s.customer_id = new.id and not s.archived and s.status not in ('Invoiced', 'Closed') and s.invoiced_amount is null
      and exists (select 1 from public.cost_lines l where l.shipment_id = s.id and not l.archived);
  return null;
end $$;
create trigger r_disbursement_to_files after update of disbursement_pct on public.customers for each row
  when (old.disbursement_pct is distinct from new.disbursement_pct) execute function private.disbursement_to_files();

-- ── 5. The same revenue everywhere ────────────────────────────────────────
create or replace view public.shipment_facts with (security_invoker = true) as
 WITH cont AS (
         SELECT c.shipment_id,
            count(*) AS containers,
            count(*) FILTER (WHERE c.gated_out_at IS NULL) AS containers_in_port,
            min(c.free_time_end) FILTER (WHERE c.gated_out_at IS NULL) AS earliest_free_time_end,
            sum(
                CASE
                    WHEN c.size_type ~~ '20%'::text THEN 1
                    WHEN c.size_type ~ '^4[05]'::text THEN 2
                    ELSE 1
                END) AS teu,
            array_agg(c.container_no ORDER BY c.container_no) AS container_nos
           FROM public.containers c
          WHERE NOT c.archived
          GROUP BY c.shipment_id
        ), pay AS (
         SELECT p.shipment_id,
            count(*) AS open_payments,
            count(*) FILTER (WHERE p.status = 'Submitted'::public.payment_status) AS payments_to_approve,
            min(p.deadline) AS earliest_payment_deadline
           FROM public.payment_requests p
          WHERE NOT p.archived AND (p.status = ANY (ARRAY['Draft'::public.payment_status, 'Submitted'::public.payment_status, 'Approved'::public.payment_status]))
          GROUP BY p.shipment_id
        ), docs AS (
         SELECT d.shipment_id,
            count(*) AS missing_documents
           FROM public.documents d
          WHERE NOT d.archived AND (d.status = ANY (ARRAY['Missing'::public.document_status, 'Rejected'::public.document_status]))
          GROUP BY d.shipment_id
        )
 SELECT s.id,
    s.file_ref,
    s.register_no,
    s.service_type,
    s.mode,
    s.regime,
    s.status,
    public.status_stage(s.status) AS stage,
    s.customer_id,
    cu.name AS customer_name,
    cu.risk_rating,
    COALESCE(s.free_days, cu.free_days) AS free_days,
    s.shipper,
    s.cargo_description,
    s.bl_or_awb_no,
    s.declaration_no,
    s.shipping_line_or_airline,
    s.vessel_or_flight,
    s.voyage,
    s.port_of_loading,
    s.port_of_discharge,
    s.etd,
    s.eta,
    s.ata,
    s.container_spec,
    GREATEST(COALESCE(cont.teu, 0::bigint)::numeric, COALESCE(s.teu, 0::numeric)) AS teu,
    COALESCE(cont.containers, 0::bigint) AS containers,
    COALESCE(cont.containers_in_port, 0::bigint) AS containers_in_port,
    cont.earliest_free_time_end,
    cont.container_nos,
    s.assigned_officer_id,
    o.full_name AS assigned_officer_name,
    s.desk_lead_id,
    s.next_step,
    s.next_action,
    s.next_action_due,
    s.next_action_owner_id,
    na.full_name AS next_action_owner_name,
    s.waiting_on,
    s.blocked_reason,
    s.blocked_at,
    s.delay_reason,
    s.pre_alert_on,
    s.opened_on,
    s.permit_agencies,
    s.permits_applied_on,
    s.permits_approved_on,
    s.permit_status,
    s.exemption_applied_on,
    s.exemption_approved_on,
    s.exemption_status,
    s.boe_submitted_on,
    s.boe_assessed_on,
    s.boe_status,
    s.duty_paid_on,
    s.line_requested_on,
    s.line_paid_on,
    s.trucks_requested_on,
    s.trucks_received_on,
    s.truck_delay_days,
    s.cleared_on,
    s.delivered_at,
    s.invoiced_at,
    s.invoice_sent_on,
    s.closed_at,
    s.currency,
    COALESCE(s.invoiced_amount, CASE WHEN s.quoted_amount IS NULL THEN s.disbursement_fee ELSE s.quoted_amount + COALESCE(s.disbursement_fee, 0) END)::numeric(14,2) AS revenue,
    COALESCE(s.actual_cost, s.estimated_cost) AS cost,
    s.margin,
    COALESCE(pay.open_payments, 0::bigint) AS open_payments,
    COALESCE(pay.payments_to_approve, 0::bigint) AS payments_to_approve,
    pay.earliest_payment_deadline,
    COALESCE(docs.missing_documents, 0::bigint) AS missing_documents,
    s.created_at,
    s.last_activity_at,
    s.fx_rate,
    s.permits,
    s.do_requested_on,
    s.terminal_requested_on,
    s.terminal_paid_on,
    s.delay_cargo,
    s.delay_permits,
    s.delay_customs,
    s.delay_line,
    s.delay_terminal,
    s.delay_clearance,
    s.delay_money,
    s.operation_date
   FROM (SELECT * FROM public.shipments UNION ALL SELECT * FROM public.field_files()) s
     JOIN (SELECT * FROM public.customers UNION ALL SELECT * FROM public.field_customers()) cu ON cu.id = s.customer_id
     LEFT JOIN public.profiles o ON o.id = s.assigned_officer_id
     LEFT JOIN public.profiles na ON na.id = s.next_action_owner_id
     LEFT JOIN cont ON cont.shipment_id = s.id
     LEFT JOIN pay ON pay.shipment_id = s.id
     LEFT JOIN docs ON docs.shipment_id = s.id
  WHERE NOT s.archived;

-- A file without an invoice in the app can be paid up to what the statement shows.
CREATE OR REPLACE FUNCTION private.receipt_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare f public.shipments; v_paid numeric;
begin
  select * into f from public.shipments where id = new.shipment_id for update;
  if f.archived or f.status not in ('Invoiced', 'Closed') then raise exception 'Only an invoiced or closed file can be marked as paid'; end if;
  if exists (select 1 from public.invoices i where i.shipment_id = f.id and not i.archived and i.status <> 'Draft') then
    raise exception 'File % has an invoice. Record the payment on the invoice', f.file_ref;
  end if;
  if new.received_on > current_date then raise exception 'The payment date cannot be in the future'; end if;
  new.currency := f.currency; new.fx_rate := f.fx_rate;
  select coalesce(sum(amount), 0) into v_paid from public.customer_receipts where shipment_id = f.id and not archived;
  if v_paid + new.amount > coalesce(f.invoiced_amount, coalesce(f.quoted_amount, 0) + coalesce(f.disbursement_fee, 0)) then
    raise exception 'That is more than the customer still owes on file %', f.file_ref;
  end if;
  return new;
end $function$

;

revoke all on function private.disbursement_rule(), private.fee_lines(), private.disbursement_to_files() from public, anon, authenticated;
