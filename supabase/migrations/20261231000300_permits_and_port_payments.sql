-- Each permit has its own dates, each part of a file has room for the reason of a delay,
-- and the shipping line and the terminal each show what was asked for and what was paid.
-- Nothing that was there is changed: files keep the permits and dates they have.

alter table public.shipments
  add column permits jsonb,
  add column do_requested_on date,
  add column terminal_requested_on date,
  add column terminal_paid_on date,
  add column delay_cargo text,
  add column delay_permits text,
  add column delay_customs text,
  add column delay_line text,
  add column delay_terminal text,
  add column delay_clearance text,
  add column delay_money text;
comment on column public.shipments.permits is
  'One line per permit: [{"name", "submitted_on", "approved_on"}]. Empty until somebody fills in the date of a single permit; until then permit_agencies and the two permit dates say it for all of them.';
comment on column public.shipments.do_requested_on is 'The delivery order was asked for at the shipping line.';

-- Who may fill in what. Everybody who may give the reason of a delay may give it for each part.
create or replace function private.file_parts(p_role text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_role
    when 'Documentation Officer' then array[
      'mode', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage', 'port_of_loading', 'port_of_discharge', 'eta', 'etd',
      'cargo_description', 'hs_codes', 'packages', 'weight_kg', 'shipper', 'container_spec', 'regime',
      'permits', 'permit_agencies', 'permits_applied_on', 'permits_approved_on', 'permit_status',
      'exemption_applied_on', 'exemption_approved_on', 'exemption_status',
      'declaration_no', 'boe_submitted_on', 'boe_assessed_on', 'boe_status']
    when 'Customer Service Officer' then '{}'::text[]
    when 'Field Clerk' then '{}'::text[]
    when 'Invoicing Officer' then array['estimated_cost', 'actual_cost', 'invoiced_amount', 'invoiced_at', 'invoice_sent_on']
  end::text[] || case when p_role in ('Documentation Officer', 'Customer Service Officer', 'Field Clerk', 'Invoicing Officer') then array['next_action', 'next_action_owner_id', 'next_action_due', 'delay_reason', 'waiting_on', 'blocked_reason',
               'status_note', 'status_evidence_id', 'delay_cargo', 'delay_permits', 'delay_customs', 'delay_line', 'delay_terminal', 'delay_clearance', 'delay_money'] end
$$;

-- Somebody filled in the permits one by one: the names, the two dates and the status of the file follow.
-- Runs before the autopilot, so the file moves on as if those dates were typed.
create or replace function private.permits_to_file()
returns trigger language plpgsql set search_path = '' as $$
declare v_rows jsonb := '[]'; r jsonb; v_name text; v_sent date; v_ok date; v_names text[] := '{}';
  n_ok int := 0; v_first date; v_last date;
begin
  if new.permits is null or (tg_op = 'UPDATE' and new.permits is not distinct from old.permits) then return new; end if;
  if jsonb_typeof(new.permits) <> 'array' then raise exception 'The permits could not be read'; end if;
  for r in select * from jsonb_array_elements(new.permits) loop
    v_name := left(upper(trim(regexp_replace(r ->> 'name', '[,;/&+\s]+', ' ', 'g'))), 40);
    if coalesce(v_name, '') = '' or v_name = any (v_names) then continue; end if;
    v_sent := nullif(r ->> 'submitted_on', '')::date; v_ok := nullif(r ->> 'approved_on', '')::date;
    v_names := v_names || v_name;
    v_rows := v_rows || jsonb_build_object('name', v_name, 'submitted_on', v_sent, 'approved_on', v_ok);
    v_first := least(v_first, v_sent); v_last := greatest(v_last, v_ok);
    if v_ok is not null then n_ok := n_ok + 1; end if;
  end loop;
  if cardinality(v_names) > 30 then raise exception 'That is too many permits for one file'; end if;
  if v_names = '{}' then new.permits := null; new.permit_agencies := null; return new; end if;
  new.permits := v_rows;
  new.permit_agencies := array_to_string(v_names, ', ');
  new.permits_applied_on := v_first;
  new.permits_approved_on := case when n_ok = cardinality(v_names) then v_last end;
  -- A status chosen by hand in the same save stays.
  if tg_op = 'INSERT' or new.permit_status is not distinct from old.permit_status then
    new.permit_status := case when n_ok = cardinality(v_names) then 'Approved' when n_ok > 0 then 'Partially Approved'
      when new.permit_status in ('Query', 'Rejected') then new.permit_status when v_first is not null then 'Submitted' end;
  end if;
  return new;
end $$;
create trigger a3_permits_to_file before insert or update on public.shipments for each row execute function private.permits_to_file();

-- The other way round: the names or a date for all permits changed (a step, a dropped paper, the file going back a stage).
-- Runs after the autopilot, which can take dates out.
create or replace function private.file_to_permits()
returns trigger language plpgsql set search_path = '' as $$
declare v_all boolean := new.permits_applied_on is distinct from old.permits_applied_on;
        v_ok boolean := new.permits_approved_on is distinct from old.permits_approved_on;
begin
  if new.permits is null or new.permits is distinct from old.permits then return new; end if;
  if new.permit_agencies is distinct from old.permit_agencies then
    select jsonb_agg(coalesce((select x from jsonb_array_elements(old.permits) x where x ->> 'name' = n.name limit 1),
                              jsonb_build_object('name', n.name, 'submitted_on', null, 'approved_on', null)) order by n.at)
      into new.permits
      from (select upper(trim(t.name)) as name, min(t.at) as at
              from regexp_split_to_table(coalesce(new.permit_agencies, ''), '[,;/&+]') with ordinality t(name, at)
             where trim(t.name) <> '' group by 1) n;
  end if;
  if new.permits is null or not (v_all or v_ok) then return new; end if;
  -- A date for the whole file fills the permits that have none, or that had the date it replaces. Taking it out empties them.
  select jsonb_agg(x
      || case when v_all and (new.permits_applied_on is null or coalesce((x ->> 'submitted_on')::date, old.permits_applied_on) is not distinct from old.permits_applied_on)
              then jsonb_build_object('submitted_on', new.permits_applied_on) else '{}' end
      || case when v_ok and (new.permits_approved_on is null or coalesce((x ->> 'approved_on')::date, old.permits_approved_on) is not distinct from old.permits_approved_on)
              then jsonb_build_object('approved_on', new.permits_approved_on) else '{}' end order by at)
    into new.permits from jsonb_array_elements(new.permits) with ordinality t(x, at);
  return new;
end $$;
create trigger b_file_to_permits before update on public.shipments for each row execute function private.file_to_permits();

-- Asking for and paying the shipping line or the terminal under Payments fills the dates on the file.
-- "Line paid" was already filled in this way. A date that is there stays.
create or replace function private.port_payment_dates()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.archived or new.payee_type not in ('Shipping Line', 'Terminal') or new.status in ('Draft', 'Rejected')
     or (tg_op = 'UPDATE' and new.status = old.status) then return new; end if;
  if new.payee_type = 'Shipping Line' then
    update public.shipments s set line_requested_on = current_date where s.id = new.shipment_id and s.line_requested_on is null;
  else
    update public.shipments s set terminal_requested_on = coalesce(s.terminal_requested_on, current_date),
           terminal_paid_on = case when new.status in ('Paid', 'Receipted') then coalesce(s.terminal_paid_on, current_date) else s.terminal_paid_on end
     where s.id = new.shipment_id
       and (s.terminal_requested_on is null or (s.terminal_paid_on is null and new.status in ('Paid', 'Receipted')));
  end if;
  return new;
end $$;
create trigger n_port_payment_dates after insert or update on public.payment_requests for each row execute function private.port_payment_dates();
revoke all on function private.permits_to_file(), private.file_to_permits(), private.port_payment_dates() from public, anon, authenticated;

-- The same view as before, with the new boxes at the end.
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
    s.delay_money
   FROM (SELECT * FROM public.shipments UNION ALL SELECT * FROM public.field_files()) s
     JOIN (SELECT * FROM public.customers UNION ALL SELECT * FROM public.field_customers()) cu ON cu.id = s.customer_id
     LEFT JOIN public.profiles o ON o.id = s.assigned_officer_id
     LEFT JOIN public.profiles na ON na.id = s.next_action_owner_id
     LEFT JOIN cont ON cont.shipment_id = s.id
     LEFT JOIN pay ON pay.shipment_id = s.id
     LEFT JOIN docs ON docs.shipment_id = s.id
  WHERE NOT s.archived;
