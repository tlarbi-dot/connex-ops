-- The operation date closes a file for the accounts of one month. A file that is not cleared
-- has none and moves to the next month by itself. The Monthly dashboard is opened by the
-- Managing Director only, and by the people they choose. No file is changed.

alter table public.shipments add column operation_date date;
comment on column public.shipments.operation_date is
  'The month this file is counted in. Empty: the day it was cleared. A file that is not cleared yet is in no month: it moves on until it is.';

-- Invoicing may fill it in as well; managers, finance, desk leads and officers already may fill in everything.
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
    when 'Invoicing Officer' then array['estimated_cost', 'actual_cost', 'invoiced_amount', 'invoiced_at', 'invoice_sent_on', 'operation_date']
  end::text[] || case when p_role in ('Documentation Officer', 'Customer Service Officer', 'Field Clerk', 'Invoicing Officer') then array['next_action', 'next_action_owner_id', 'next_action_due', 'delay_reason', 'waiting_on', 'blocked_reason',
               'status_note', 'status_evidence_id', 'delay_cargo', 'delay_permits', 'delay_customs', 'delay_line', 'delay_terminal', 'delay_clearance', 'delay_money'] end
$$;


-- Runs after the autopilot, so it sees the stage and the dates as they will be saved.
create or replace function private.operation_date_rule()
returns trigger language plpgsql set search_path = '' as $$
declare v_done boolean := new.cleared_on is not null or new.status in ('Delivered', 'Invoicing Pending', 'Invoiced', 'Closed');
        v_from date := coalesce(new.cleared_on, new.pre_alert_on, new.opened_on, new.created_at::date);
begin
  if new.operation_date is null then return new; end if;
  if tg_op = 'UPDATE' and new.operation_date is not distinct from old.operation_date then
    -- The file was opened again, or cleared later than this date: it follows the cleared date again.
    if not v_done or new.operation_date < new.cleared_on then new.operation_date := null; end if;
    return new;
  end if;
  if not v_done then
    raise exception 'File % is not cleared yet, so it cannot be closed for a month. It moves to the next month by itself. Fill in "Customs cleared" first', new.file_ref;
  elsif new.operation_date < v_from then
    raise exception 'The operation date of file % cannot be before %', new.file_ref,
      to_char(v_from, 'DD Mon YYYY') || case when new.cleared_on is null then ', the day it came in' else ', the day it was cleared' end;
  elsif new.operation_date > current_date + 31 then
    raise exception 'The operation date of file % can be at most one month ahead', new.file_ref;
  end if;
  return new;
end $$;
create trigger c_operation_date before insert or update on public.shipments for each row execute function private.operation_date_rule();
revoke all on function private.operation_date_rule() from public, anon, authenticated;

-- Who may open the Monthly dashboard, next to the Managing Director. Only they can change it.
create or replace function private.limits_need_md()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.is_managing_director() then return new; end if;
  if new.key like 'authority.%' or (tg_op = 'UPDATE' and old.key like 'authority.%') then
    raise exception 'Only the Managing Director can change approval limits';
  end if;
  if new.key like 'access.%' or (tg_op = 'UPDATE' and old.key like 'access.%') then
    raise exception 'Only the Managing Director can choose who sees this page';
  end if;
  return new;
end $$;
insert into public.settings (key, value, description)
values ('access.monthly', '{"people": []}', 'Who may open the Monthly dashboard, next to the Managing Director.')
on conflict (key) do nothing;

-- The same view as before, with the new box at the end.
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
