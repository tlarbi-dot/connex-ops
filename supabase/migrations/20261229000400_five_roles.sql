-- Step 4: five new roles, each with its own limits.
--   Support Team Leader  works on every file like an officer and shares out the work
--   Documentation        papers, permits and BOE steps
--   Customer Service     customers, comments, asking for papers
--   Field Clerk          containers, trucks, deliveries, photos, own cash advances; sees no prices
--   Invoicing officer    cost lines and invoices
-- None of them approves or pays. The roles that were already there keep exactly what they had.
-- A new role name cannot be used in the transaction that adds it, so the rules compare names as text.

alter type public.user_role add value if not exists 'Support Team Leader' after 'Desk Lead';
alter type public.user_role add value if not exists 'Documentation Officer' after 'Officer';
alter type public.user_role add value if not exists 'Customer Service Officer' after 'Documentation Officer';
alter type public.user_role add value if not exists 'Field Clerk' after 'Customer Service Officer';
alter type public.user_role add value if not exists 'Invoicing Officer' after 'Field Clerk';

-- ── Who may work on what ──────────────────────────────────────────────────
create or replace function public.can_work(p_area text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_role text := public.current_role_name()::text;
begin
  if v_role is null or v_role = 'Viewer' then return false; end if;
  return case v_role
    when 'Documentation Officer'    then p_area in ('file', 'papers', 'check_papers')
    when 'Customer Service Officer' then p_area in ('file', 'papers', 'customers')
    when 'Field Clerk'              then p_area in ('papers', 'field')
    when 'Invoicing Officer'        then p_area in ('file', 'costs')
    else true end;                                                  -- everyone else: as before
end $$;

create or replace function public.can_see_prices()
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce(public.current_role_name()::text <> 'Field Clerk', false);
end $$;

/* Papers that show amounts stay closed to a Field Clerk, unless they added the paper themselves. */
create or replace function public.can_see_paper(p_id uuid, p_type text, p_by uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if public.can_see_prices() then return true; end if;
  if public.current_role_name() is null then return false; end if;
  return coalesce(p_by = public.current_profile_id(), false)
      or (p_type not in ('Commercial Invoice', 'Assessment', 'Receipt')
          and not exists (select 1 from public.payment_requests p where p_id in (p.supporting_doc_id, p.receipt_doc_id)));
end $$;

/* The parts of a file a role may change by hand. Null: all of it. */
create or replace function private.file_parts(p_role text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_role
    when 'Documentation Officer' then array[
      'mode', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage', 'port_of_loading', 'port_of_discharge', 'eta', 'etd',
      'cargo_description', 'hs_codes', 'packages', 'weight_kg', 'shipper', 'container_spec', 'regime',
      'permit_agencies', 'permits_applied_on', 'permits_approved_on', 'permit_status',
      'exemption_applied_on', 'exemption_approved_on', 'exemption_status',
      'declaration_no', 'boe_submitted_on', 'boe_assessed_on', 'boe_status']
    when 'Customer Service Officer' then '{}'::text[]
    when 'Field Clerk' then '{}'::text[]
    when 'Invoicing Officer' then array['estimated_cost', 'actual_cost', 'invoiced_amount', 'invoiced_at', 'invoice_sent_on']
  end::text[] || case when p_role in ('Documentation Officer', 'Customer Service Officer', 'Field Clerk', 'Invoicing Officer') then array['next_action', 'next_action_owner_id', 'next_action_due', 'delay_reason', 'waiting_on', 'blocked_reason',
               'status_note', 'status_evidence_id'] end
$$;

-- ── Limits inside a file ──────────────────────────────────────────────────
/* Runs before every other rule on the file, so it sees only what the person typed.
   Changes the system makes by itself (last truck delivered, invoice issued) come from another trigger and pass. */
create or replace function private.role_file_parts()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_role text := public.current_role_name()::text; v_parts text[] := private.file_parts(v_role); v_no text;
begin
  if auth.uid() is null or v_parts is null or pg_trigger_depth() > 1 then return new; end if;
  select string_agg(replace(n.key, '_', ' '), ', ' order by n.key) into v_no
    from jsonb_each(to_jsonb(new)) n
   where n.key <> 'margin' and n.key <> all (v_parts) and n.value is distinct from to_jsonb(old) -> n.key;
  if v_no is not null then raise exception 'Your role (%) cannot change this on a file: %', v_role, v_no; end if;
  return new;
end $$;
create trigger a0_role_file_parts before update on public.shipments for each row execute function private.role_file_parts();

create or replace function private.role_steps()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_role text := public.current_role_name()::text; v_parts text[] := private.file_parts(v_role);
begin
  if auth.uid() is null or v_parts is null or pg_trigger_depth() > 1 then return new; end if;
  if not exists (select 1 from public.work_steps w where w.key = new.step and w.date_column = any (v_parts)) then
    raise exception 'Your role (%) cannot record this step', v_role;
  end if;
  return new;
end $$;
create trigger a0_role_steps before insert or update on public.shipment_steps for each row execute function private.role_steps();

create or replace function private.role_papers()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.can_work('check_papers') then return new; end if;
  if new.status in ('Verified', 'Rejected') and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    raise exception 'Only documentation, an officer or a manager can verify or reject a paper';
  end if;
  if tg_op = 'UPDATE' and (new.archived is distinct from old.archived or new.shipment_id is distinct from old.shipment_id
       or new.doc_type is distinct from old.doc_type or (old.file_path is not null and new.file_path is distinct from old.file_path)) then
    raise exception 'Only documentation, an officer or a manager can change a paper that is already in';
  end if;
  return new;
end $$;
create trigger a0_role_papers before insert or update on public.documents for each row execute function private.role_papers();

-- ── Money ─────────────────────────────────────────────────────────────────
-- Invoicing officers raise and change invoices. Money received stays with finance and the managers.
create or replace function private.money_controls()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_role text := public.current_role_name()::text;
begin
  if auth.uid() is null or v_role in ('Finance', 'Operations Manager', 'Managing Director', 'Admin') then return new; end if;
  if tg_table_name = 'invoices' then
    if v_role is distinct from 'Invoicing Officer' then raise exception 'Only invoicing, finance or a manager can raise or change invoices'; end if;
    if new.amount_paid is distinct from (case when tg_op = 'UPDATE' then old.amount_paid else 0 end)
       or (new.status in ('Paid', 'Part-paid') and (tg_op = 'INSERT' or new.status is distinct from old.status)) then
      raise exception 'Only finance or a manager can record money received';
    end if;
  elsif new.rate_card is distinct from (case when tg_op = 'UPDATE' then old.rate_card else '{}'::jsonb end) then
    raise exception 'Only finance or a manager can change a price list';
  end if;
  return new;
end $$;

-- Whatever the limits say, these five roles never approve.
create or replace function private.assert_within_limit(p_setting text, p_amount numeric, p_currency text)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_role public.user_role := public.current_role_name();
  v_limits jsonb := public.setting(p_setting) -> 'limits';
  v_rate numeric := (public.setting('fx_to_ghs') ->> p_currency)::numeric;
  v_ghs numeric;
begin
  if auth.uid() is null then return; end if;                       -- system / service role
  if v_role is null then raise exception 'Your account is not active'; end if;
  if v_role::text in ('Support Team Leader', 'Documentation Officer', 'Customer Service Officer', 'Field Clerk', 'Invoicing Officer') then
    raise exception 'Your role (%) does not approve payments', v_role;
  end if;
  if v_rate is null or v_rate <= 0 then
    raise exception 'No exchange rate for % in settings (fx_to_ghs)', p_currency;
  end if;
  v_ghs := p_amount * v_rate;
  if v_limits ? v_role::text and v_limits -> v_role::text = 'null'::jsonb then return; end if;  -- no limit
  if v_ghs > coalesce((v_limits ->> v_role::text)::numeric, 0) then
    raise exception 'Above your approval limit: % can approve up to GHS % (this is GHS %)',
      v_role, coalesce((v_limits ->> v_role::text)::numeric, 0), round(v_ghs, 2);
  end if;
end $$;

-- ── Files, customers and trucks without prices ────────────────────────────
/* A Field Clerk cannot read these tables at all. They read the same rows here, with the amounts taken out.
   For every other role these return nothing: they read the tables. */
create or replace function public.field_files(p_id uuid default null)
returns setof public.shipments language sql stable security definer rows 1 set search_path = '' as $$
  select (jsonb_populate_record(s, '{"quoted_amount":null,"estimated_cost":null,"actual_cost":null,"invoiced_amount":null,"margin":null}')).*
    from public.shipments s
   where (select public.current_role_name()::text = 'Field Clerk') and (p_id is null or s.id = p_id)
$$;
create or replace function public.field_customers(p_id uuid default null)
returns setof public.customers language sql stable security definer rows 1 set search_path = '' as $$
  select (jsonb_populate_record(c, '{"rate_card":{},"credit_terms_days":0,"notes":null}')).*
    from public.customers c
   where (select public.current_role_name()::text = 'Field Clerk') and (p_id is null or c.id = p_id)
$$;
create or replace function public.field_trucks(p_shipment_id uuid)
returns setof public.transport_jobs language sql stable security definer set search_path = '' as $$
  select (jsonb_populate_record(j, '{"rate":null}')).*
    from public.transport_jobs j
   where (select public.current_role_name()::text = 'Field Clerk') and j.shipment_id = p_shipment_id
$$;

/* Moves a truck on for a Field Clerk, who cannot read the row because of its rate. */
create or replace function public.field_truck_step(p_id uuid, p_status public.transport_status, p_at timestamptz default null, p_pod_doc_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_at timestamptz := coalesce(p_at, now()); j public.transport_jobs;
begin
  if not public.can_work('field') then raise exception 'Your role cannot update trucks'; end if;
  select * into j from public.transport_jobs x where x.id = p_id and not x.archived for update;
  if not found then raise exception 'That truck is no longer on the file'; end if;
  if p_pod_doc_id is not null and not exists (select 1 from public.documents d
       where d.id = p_pod_doc_id and d.shipment_id = j.shipment_id and not d.archived) then
    raise exception 'The proof of delivery must be a paper on this file';
  end if;
  update public.transport_jobs x set status = p_status,
         pickup_at = case when p_status in ('Dispatched', 'In transit') then v_at else x.pickup_at end,
         delivered_at = case when p_status = 'Delivered' then v_at else x.delivered_at end,
         pod_doc_id = case when p_status = 'Delivered' then coalesce(p_pod_doc_id, x.pod_doc_id) else x.pod_doc_id end
   where x.id = p_id;
end $$;

-- The same views as before. A Field Clerk gets the rows from the functions above.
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
    s.last_activity_at
   FROM (SELECT * FROM public.shipments UNION ALL SELECT * FROM public.field_files()) s
     JOIN (SELECT * FROM public.customers UNION ALL SELECT * FROM public.field_customers()) cu ON cu.id = s.customer_id
     LEFT JOIN public.profiles o ON o.id = s.assigned_officer_id
     LEFT JOIN public.profiles na ON na.id = s.next_action_owner_id
     LEFT JOIN cont ON cont.shipment_id = s.id
     LEFT JOIN pay ON pay.shipment_id = s.id
     LEFT JOIN docs ON docs.shipment_id = s.id
  WHERE NOT s.archived;

create or replace view public.open_shipments_overview with (security_invoker = true) as
 WITH thresholds AS (
         SELECT COALESCE((public.setting('thresholds.free_time'::text) ->> 'amber_days'::text)::integer, 3) AS ft_amber,
            COALESCE((public.setting('thresholds.free_time'::text) ->> 'red_days'::text)::integer, 1) AS ft_red,
            COALESCE((public.setting('thresholds.payment_deadline'::text) ->> 'amber_hours'::text)::integer, 48) AS pay_amber,
            COALESCE((public.setting('thresholds.payment_deadline'::text) ->> 'red_hours'::text)::integer, 24) AS pay_red
        ), cont AS (
         SELECT containers.shipment_id,
            count(*) AS containers,
            count(*) FILTER (WHERE containers.gated_out_at IS NULL) AS containers_in_port,
            min(containers.free_time_end) FILTER (WHERE containers.gated_out_at IS NULL) AS earliest_free_time_end
           FROM public.containers
          WHERE NOT containers.archived
          GROUP BY containers.shipment_id
        ), pay AS (
         SELECT payment_requests.shipment_id,
            count(*) AS open_payment_requests,
            count(*) FILTER (WHERE payment_requests.priority = 'Critical'::public.priority) AS critical_payment_requests,
            min(payment_requests.deadline) AS earliest_payment_deadline,
            jsonb_agg(jsonb_build_object('id', payment_requests.id, 'payee', payment_requests.payee, 'payee_type', payment_requests.payee_type, 'amount', payment_requests.amount, 'currency', payment_requests.currency, 'deadline', payment_requests.deadline, 'priority', payment_requests.priority, 'status', payment_requests.status) ORDER BY payment_requests.deadline) AS payment_requests
           FROM public.payment_requests
          WHERE NOT payment_requests.archived AND (payment_requests.status = ANY (ARRAY['Draft'::public.payment_status, 'Submitted'::public.payment_status, 'Approved'::public.payment_status]))
          GROUP BY payment_requests.shipment_id
        ), pay_totals AS (
         SELECT x.shipment_id,
            jsonb_object_agg(x.currency, x.total) AS open_payment_amounts
           FROM ( SELECT payment_requests.shipment_id,
                    payment_requests.currency,
                    sum(payment_requests.amount) AS total
                   FROM public.payment_requests
                  WHERE NOT payment_requests.archived AND (payment_requests.status = ANY (ARRAY['Draft'::public.payment_status, 'Submitted'::public.payment_status, 'Approved'::public.payment_status]))
                  GROUP BY payment_requests.shipment_id, payment_requests.currency) x
          GROUP BY x.shipment_id
        )
 SELECT s.id,
    s.file_ref,
    s.service_type,
    s.mode,
    s.status,
    public.status_stage(s.status) AS stage,
    s.customer_id,
    cu.name AS customer_name,
    cu.risk_rating,
    s.bl_or_awb_no,
    s.declaration_no,
    s.vessel_or_flight,
    s.eta,
    s.ata,
    s.assigned_officer_id,
    o.full_name AS assigned_officer_name,
    s.desk_lead_id,
    dl.full_name AS desk_lead_name,
    s.next_action,
    s.next_action_owner_id,
    na.full_name AS next_action_owner_name,
    s.next_action_due,
    s.next_action_due < now() AS next_action_overdue,
    s.delay_reason,
    s.currency,
    s.quoted_amount,
    s.estimated_cost,
    s.actual_cost,
    s.invoiced_amount,
    s.margin,
    COALESCE(cont.containers, 0::bigint) AS containers,
    COALESCE(cont.containers_in_port, 0::bigint) AS containers_in_port,
    cont.earliest_free_time_end,
    cont.earliest_free_time_end - CURRENT_DATE AS free_days_left,
        CASE
            WHEN cont.earliest_free_time_end IS NULL THEN NULL::text
            WHEN (cont.earliest_free_time_end - CURRENT_DATE) <= t.ft_red THEN 'Red'::text
            WHEN (cont.earliest_free_time_end - CURRENT_DATE) <= t.ft_amber THEN 'Amber'::text
            ELSE 'Green'::text
        END AS free_time_rag,
    COALESCE(pay.open_payment_requests, 0::bigint) AS open_payment_requests,
    COALESCE(pay.critical_payment_requests, 0::bigint) AS critical_payment_requests,
    COALESCE(pt.open_payment_amounts, '{}'::jsonb) AS open_payment_amounts,
    pay.earliest_payment_deadline,
        CASE
            WHEN pay.earliest_payment_deadline IS NULL THEN NULL::text
            WHEN pay.earliest_payment_deadline <= (now() + make_interval(hours => t.pay_red)) THEN 'Red'::text
            WHEN pay.earliest_payment_deadline <= (now() + make_interval(hours => t.pay_amber)) THEN 'Amber'::text
            ELSE 'Green'::text
        END AS payment_rag,
    COALESCE(pay.payment_requests, '[]'::jsonb) AS payment_requests,
    s.created_at,
    s.updated_at
   FROM (SELECT * FROM public.shipments UNION ALL SELECT * FROM public.field_files()) s
     CROSS JOIN thresholds t
     JOIN (SELECT * FROM public.customers UNION ALL SELECT * FROM public.field_customers()) cu ON cu.id = s.customer_id
     LEFT JOIN public.profiles o ON o.id = s.assigned_officer_id
     LEFT JOIN public.profiles dl ON dl.id = s.desk_lead_id
     LEFT JOIN public.profiles na ON na.id = s.next_action_owner_id
     LEFT JOIN cont ON cont.shipment_id = s.id
     LEFT JOIN pay ON pay.shipment_id = s.id
     LEFT JOIN pay_totals pt ON pt.shipment_id = s.id
  WHERE NOT s.archived AND s.status <> 'Closed'::public.shipment_status;

create or replace view public.container_status with (security_invoker = true) as
 SELECT c.id,
    c.created_at,
    c.created_by,
    c.updated_at,
    c.updated_by,
    c.archived,
    c.shipment_id,
    c.container_no,
    c.size_type,
    c.seal_no,
    c.discharge_date,
    c.free_days,
    c.free_time_end,
    c.released_at,
    c.gated_out_at,
    c.empty_return_due,
    c.empty_returned_at,
    c.demurrage_days,
    c.detention_days,
    c.demurrage_cost,
    c.detention_cost,
    s.file_ref,
        CASE
            WHEN c.gated_out_at IS NULL AND c.free_time_end IS NOT NULL THEN c.free_time_end - CURRENT_DATE
            ELSE NULL::integer
        END AS free_days_left,
        CASE
            WHEN c.free_time_end IS NULL THEN NULL::integer
            ELSE GREATEST(0, COALESCE((c.gated_out_at AT TIME ZONE 'UTC'::text)::date, CURRENT_DATE) - c.free_time_end)
        END AS demurrage_days_to_date,
        CASE
            WHEN c.empty_return_due IS NULL OR c.gated_out_at IS NULL THEN NULL::integer
            ELSE GREATEST(0, COALESCE((c.empty_returned_at AT TIME ZONE 'UTC'::text)::date, CURRENT_DATE) - c.empty_return_due)
        END AS detention_days_to_date
   FROM public.containers c
     JOIN (SELECT * FROM public.shipments UNION ALL SELECT * FROM public.field_files()) s ON s.id = c.shipment_id
  WHERE NOT c.archived;

create or replace view public.warehouse_stock with (security_invoker = true) as
 SELECT m.customer_id,
    c.name AS customer_name,
    lower(m.item) AS item_key,
    min(m.item) AS item,
    m.unit,
    sum(
        CASE
            WHEN m.movement_type = 'Dispatch'::public.movement_type THEN - m.quantity
            ELSE m.quantity
        END) AS quantity,
    string_agg(DISTINCT m.location, ', '::text) AS locations,
    max(m.moved_at) AS last_moved_at
   FROM public.warehouse_movements m
     JOIN (SELECT * FROM public.customers UNION ALL SELECT * FROM public.field_customers()) c ON c.id = m.customer_id
  WHERE NOT m.archived
  GROUP BY m.customer_id, c.name, (lower(m.item)), m.unit;

-- ── Who reads and writes each table ───────────────────────────────────────
do $$
declare t text; a text;
begin
  -- The amounts: everyone who could read them before, but not a Field Clerk.
  foreach t in array array['shipments', 'customers', 'transport_jobs', 'cost_lines', 'invoices', 'payment_requests'] loop
    execute format('alter policy "Active staff read" on public.%I using ((select public.can_see_prices()))', t);
  end loop;
  -- Who adds and who edits.
  for t, a in select * from (values ('containers', 'field'), ('transport_jobs', 'field'), ('warehouse_movements', 'field'),
      ('cost_lines', 'costs'), ('payment_requests', 'payments'), ('customers', 'customers'), ('document_custody', 'papers')) v loop
    execute format('alter policy "Active staff add" on public.%I with check ((select public.can_work(%L)))', t, a);
    execute format('alter policy "Active staff edit" on public.%I using ((select public.can_work(%L))) with check ((select public.can_work(%L)))', t, a, a);
  end loop;
end $$;

alter policy "Active staff add" on public.shipments with check ((select public.can_work('open_file')));
alter policy "Active staff edit" on public.shipments using ((select public.can_work('file'))) with check ((select public.can_work('file')));
alter policy "Active staff add" on public.shipment_steps with check ((select public.can_work('file')));
alter policy "Active staff edit" on public.shipment_steps using ((select public.can_work('file'))) with check ((select public.can_work('file')));
alter policy "Active staff add" on public.milestones with check ((select public.can_work('open_file')));
alter policy "Active staff edit" on public.milestones using ((select public.can_work('open_file'))) with check ((select public.can_work('open_file')));
alter policy "Active staff add" on public.transport_jobs
  with check ((select public.can_work('field')) and ((select public.can_see_prices()) or rate is null));

-- Everyone who works on files may add a paper (their proof or photo). Changing one is for those who look after papers.
alter policy "Active staff read" on public.documents
  using ((select public.is_active_user()) and ((select public.can_see_prices()) or public.can_see_paper(id, doc_type::text, uploaded_by)));
alter policy "Active staff edit" on public.documents using ((select public.can_work('papers'))) with check ((select public.can_work('papers')));
alter policy "Active staff read documents" on storage.objects
  using (bucket_id = 'documents' and (select public.is_active_user())
         and ((select public.can_see_prices()) or owner_id = (select auth.uid())::text
              or exists (select 1 from public.documents d where d.file_path = name)));

-- A handover is confirmed by the person who receives it, whatever their role.
alter policy "Active staff add" on public.handovers with check ((select public.can_work('papers')));
alter policy "Active staff edit" on public.handovers
  using ((select public.can_work('papers')) or ((select public.can_write()) and to_user = (select public.current_profile_id())))
  with check ((select public.can_work('papers')) or ((select public.can_write()) and to_user = (select public.current_profile_id())));

-- Cash: a Field Clerk sees and asks for their own only. Anyone may retire the cash they were given.
alter policy "Active staff read" on public.cash_advances
  using ((select public.is_active_user()) and ((select public.can_see_prices()) or officer_id = (select public.current_profile_id())));
alter policy "Active staff add" on public.cash_advances
  with check ((select public.can_work('cash')) or ((select public.current_role_name())::text = 'Field Clerk' and officer_id = (select public.current_profile_id())));
alter policy "Active staff edit" on public.cash_advances
  using ((select public.can_work('cash')) or ((select public.can_write()) and officer_id = (select public.current_profile_id())))
  with check ((select public.can_work('cash')) or ((select public.can_write()) and officer_id = (select public.current_profile_id())));
alter policy "Active staff read" on public.cash_advance_receipts
  using ((select public.is_active_user()) and exists (select 1 from public.cash_advances a where a.id = cash_advance_id));
alter policy "Active staff add" on public.cash_advance_receipts
  with check ((select public.can_work('cash')) or ((select public.can_write()) and exists (select 1 from public.cash_advances a
                where a.id = cash_advance_id and a.officer_id = (select public.current_profile_id()))));
alter policy "Active staff edit" on public.cash_advance_receipts
  using ((select public.can_work('cash'))) with check ((select public.can_work('cash')));

-- The system writes the amount paid in the reason of two status changes. Those lines stay closed to a Field Clerk.
alter policy "Active staff read" on public.milestones
  using ((select public.is_active_user()) and ((select public.can_see_prices()) or note is null or note not like 'Payment to % recorded as paid: %'));

revoke execute on function public.can_work(text), public.can_see_prices(), public.can_see_paper(uuid, text, uuid), public.field_files(uuid),
  public.field_customers(uuid), public.field_trucks(uuid), public.field_truck_step(uuid, public.transport_status, timestamptz, uuid) from public, anon;
grant execute on function public.can_work(text), public.can_see_prices(), public.can_see_paper(uuid, text, uuid), public.field_files(uuid),
  public.field_customers(uuid), public.field_trucks(uuid), public.field_truck_step(uuid, public.transport_status, timestamptz, uuid) to authenticated, service_role;
revoke all on public.open_shipments_overview, public.shipment_facts, public.container_status, public.warehouse_stock from public, anon, authenticated, service_role;
grant select on public.open_shipments_overview, public.shipment_facts, public.container_status, public.warehouse_stock to authenticated, service_role;
