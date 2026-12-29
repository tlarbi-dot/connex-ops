-- Step 5: every record with a currency keeps its own exchange rate, in GHS for 1 unit.
-- The rate starts from Settings (fx_to_ghs) and may be typed on the record. A later change in Settings leaves old records alone.
-- Cost lines may now be in another currency than GHS.

alter table public.cost_lines add column currency char(3) not null default 'GHS';

-- 0 means "not given": the trigger below fills it in before the row is saved.
alter table public.shipments        add column fx_rate numeric(14,6) not null default 0;
alter table public.payment_requests add column fx_rate numeric(14,6) not null default 0;
alter table public.cost_lines       add column fx_rate numeric(14,6) not null default 0;
alter table public.invoices         add column fx_rate numeric(14,6) not null default 0;

create function private.rate_today(p_currency text)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when p_currency = 'GHS' then 1 else (public.setting('fx_to_ghs') ->> p_currency)::numeric end
$$;

-- What is already there gets today's rate. This is not a change made by anyone, so no other rule runs.
do $$
declare t text;
begin
  foreach t in array array['shipments', 'payment_requests', 'cost_lines', 'invoices'] loop
    execute format('alter table public.%I disable trigger user', t);
    execute format('update public.%I set fx_rate = coalesce(nullif(private.rate_today(currency), 0), 1)', t);
    execute format('alter table public.%I enable trigger user', t);
    execute format('alter table public.%I add constraint %I check (fx_rate > 0)', t, t || '_fx_rate_above_zero');
    execute format('comment on column public.%I.fx_rate is %L', t, 'GHS for 1 unit of currency, as agreed for this record');
  end loop;
end $$;

create function private.fill_rate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.currency = 'GHS' then new.fx_rate := 1; return new; end if;
  -- Another currency without another rate: the old rate was for the old currency.
  if coalesce(new.fx_rate, 0) = 0 or (tg_op = 'UPDATE' and new.currency <> old.currency and new.fx_rate = old.fx_rate) then
    new.fx_rate := private.rate_today(new.currency);
    if coalesce(new.fx_rate, 0) <= 0 then
      raise exception 'There is no exchange rate for %. Type one, or set it in Limits & thresholds', new.currency;
    end if;
  end if;
  return new;
end $$;
-- After the role limits (a0), before everything else.
create trigger a1_fill_rate before insert or update on public.shipments        for each row execute function private.fill_rate();
create trigger a1_fill_rate before insert or update on public.payment_requests for each row execute function private.fill_rate();
create trigger a1_fill_rate before insert or update on public.cost_lines       for each row execute function private.fill_rate();
create trigger a1_fill_rate before insert or update on public.invoices         for each row execute function private.fill_rate();

/* The approval limit is already checked at the rate in Settings. It must also hold at the rate on the request,
   so a low or a high typed rate never gets a payment past somebody's limit. */
create function private.payment_rate_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;                    -- system / service role
  if old.status <> 'Draft' and new.fx_rate is distinct from old.fx_rate then
    raise exception 'The exchange rate cannot change after a request is submitted. Reject it and raise a new one';
  end if;
  if new.status = 'Approved' and old.status is distinct from new.status then
    perform private.assert_within_limit('authority.payment_request', round(new.amount * new.fx_rate, 2), 'GHS');
  end if;
  return new;
end $$;
create trigger e_payment_rate before update on public.payment_requests for each row execute function private.payment_rate_rules();

-- The same view as before, with the rate of the file at the end.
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
    COALESCE(s.invoiced_amount, s.quoted_amount) AS revenue,
    COALESCE(s.actual_cost, s.estimated_cost) AS cost,
    s.margin,
    COALESCE(pay.open_payments, 0::bigint) AS open_payments,
    COALESCE(pay.payments_to_approve, 0::bigint) AS payments_to_approve,
    pay.earliest_payment_deadline,
    COALESCE(docs.missing_documents, 0::bigint) AS missing_documents,
    s.created_at,
    s.last_activity_at,
    s.fx_rate
   FROM (SELECT * FROM public.shipments UNION ALL SELECT * FROM public.field_files()) s
     JOIN (SELECT * FROM public.customers UNION ALL SELECT * FROM public.field_customers()) cu ON cu.id = s.customer_id
     LEFT JOIN public.profiles o ON o.id = s.assigned_officer_id
     LEFT JOIN public.profiles na ON na.id = s.next_action_owner_id
     LEFT JOIN cont ON cont.shipment_id = s.id
     LEFT JOIN pay ON pay.shipment_id = s.id
     LEFT JOIN docs ON docs.shipment_id = s.id
  WHERE NOT s.archived;
