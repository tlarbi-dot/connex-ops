-- CONNEX ERP · 12 · The 14 statuses of a file
-- The 9 stage names become the 14 agreed names. The 14 working steps, their dates, the notes and the history stay.
-- Files and history already in the system are given the new name that says the same thing.

-- ── New list of statuses ──────────────────────────────────────────────────
-- Two views read the status. They are put back below exactly as they were.
create temporary table saved_views as
select c.relname::text as name, pg_get_viewdef(c.oid) as body, obj_description(c.oid, 'pg_class') as about
  from pg_class c where c.oid in ('public.open_shipments_overview'::regclass, 'public.shipment_facts'::regclass);
drop view public.open_shipments_overview, public.shipment_facts;
drop function public.advance_shipment(uuid, public.shipment_status, text, uuid);
alter table public.milestones drop column stage;
drop function public.status_stage(public.shipment_status);
alter type public.shipment_status rename to shipment_status_before;

-- Order matters: stage number = position.
create type public.shipment_status as enum (
  'New',
  'Documents Pending',
  'Documentation in Progress',
  'Assessment Completed',
  'Payment Pending',
  'Clearance in Progress',
  'Release Pending',
  'Released',
  'Transport Arranged',
  'In Transit',
  'Delivered',
  'Invoicing Pending',
  'Invoiced',
  'Closed');

alter table public.shipments alter column status drop default;
alter table public.shipments alter column status type public.shipment_status using (case status::text
    when 'Opened' then 'New' when 'Documentation' then 'Documentation in Progress' when 'Permits & exemptions' then 'Documentation in Progress'
    when 'Declared' then case when boe_assessed_on is null then 'Documentation in Progress' else 'Assessment Completed' end
    when 'Duty paid' then case when line_paid_on is null then 'Clearance in Progress' else 'Release Pending' end
    else status::text end)::public.shipment_status;
alter table public.shipments alter column status set default 'New';
alter table public.milestones
  alter column status_from type public.shipment_status using (case status_from::text
    when 'Opened' then 'New' when 'Documentation' then 'Documentation in Progress' when 'Permits & exemptions' then 'Documentation in Progress'
    when 'Declared' then 'Documentation in Progress'
    when 'Duty paid' then 'Clearance in Progress'
    else status_from::text end)::public.shipment_status,
  alter column status_to type public.shipment_status using (case status_to::text
    when 'Opened' then 'New' when 'Documentation' then 'Documentation in Progress' when 'Permits & exemptions' then 'Documentation in Progress'
    when 'Declared' then 'Documentation in Progress'
    when 'Duty paid' then 'Clearance in Progress'
    else status_to::text end)::public.shipment_status;
alter table public.work_steps alter column moves_to type public.shipment_status using (case moves_to::text
    when 'Opened' then 'New' when 'Documentation' then 'Documentation in Progress' when 'Permits & exemptions' then 'Documentation in Progress'
    when 'Declared' then 'Documentation in Progress'
    when 'Duty paid' then 'Clearance in Progress'
    else moves_to::text end)::public.shipment_status;
update public.work_steps set moves_to = 'Assessment Completed' where key = 'boe_assessed';
drop type public.shipment_status_before;

-- Stage number (1-14) of a status.
create function public.status_stage(s public.shipment_status)
returns smallint language sql immutable parallel safe set search_path = '' as $$
  select case s
    when 'New' then 1 when 'Documents Pending' then 2 when 'Documentation in Progress' then 3 when 'Assessment Completed' then 4
    when 'Payment Pending' then 5 when 'Clearance in Progress' then 6 when 'Release Pending' then 7 when 'Released' then 8
    when 'Transport Arranged' then 9 when 'In Transit' then 10 when 'Delivered' then 11 when 'Invoicing Pending' then 12
    when 'Invoiced' then 13 when 'Closed' then 14 end::smallint
$$;
alter table public.milestones add column stage smallint generated always as (public.status_stage(status_to)) stored;

do $$
declare v record;
begin
  for v in select * from saved_views loop
    execute format('create view public.%I with (security_invoker = true) as %s', v.name, v.body);
    execute format('comment on view public.%I is %L', v.name, v.about);
  end loop;
end $$;
drop table saved_views;

-- ── When a file gets which status ─────────────────────────────────────────
-- What comes next: steps that belong to an earlier stage are behind us.
create or replace function private.next_step(s public.shipments, p_skipped text[])
returns text language sql stable set search_path = '' as $$
  with st as (
    select w.key, w.position, w.moves_to, (to_jsonb(s) ->> w.date_column) is not null as done
      from public.work_steps w
     where s.service_type = any (w.services) and not w.archived)
  select st.key from st
   where not st.done and st.key <> all (p_skipped)
     and st.position > coalesce((select max(d.position) from st d
                                  where (d.moves_to is not null and (d.done or d.moves_to < s.status))
                                     or (d.key = 'trucks_received' and s.status >= 'In Transit')), 0)
   order by st.position limit 1
$$;

-- Unchanged, except for the names and the shipping line (Release Pending).
create or replace function private.shipment_autopilot()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.current_profile_id();
  v_register boolean := tg_op = 'INSERT' and new.register_no is not null;
  v_old jsonb := '{}'; v_new jsonb;
  v_skipped text[] := '{}';
  v_back boolean := false;
  v_top public.shipment_status;
  v_step public.work_steps;
  w public.work_steps;
begin
  new.bl_or_awb_no := nullif(upper(regexp_replace(trim(new.bl_or_awb_no), '\s+', ' ', 'g')), '');
  new.declaration_no := nullif(upper(trim(new.declaration_no)), '');

  if tg_op = 'INSERT' then
    if not v_register then new.opened_on := coalesce(new.opened_on, current_date); end if;
    new.next_action_auto := new.next_action is null;
    new.price_manual := new.quoted_amount is not null;
  else
    v_old := to_jsonb(old);
    -- Typing a next action switches the automatic one off; clearing it switches it on again.
    if new.next_action is distinct from old.next_action then new.next_action_auto := new.next_action is null; end if;
    if new.quoted_amount is distinct from old.quoted_amount
       and coalesce(current_setting('connex.auto_price', true), '') <> 'on' then
      new.price_manual := new.quoted_amount is not null;
    end if;
    select coalesce(array_agg(x.step), '{}') into v_skipped
      from public.shipment_steps x where x.shipment_id = new.id and x.skipped and not x.archived;
  end if;

  if not v_register and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    -- A person chose the stage: stamp that stage's date, and take back the stages after it.
    if new.status = 'Assessment Completed' then new.boe_assessed_on := coalesce(new.boe_assessed_on, current_date); end if;
    if new.service_type = 'Import' then
      if new.status = 'Clearance in Progress' then new.duty_paid_on := coalesce(new.duty_paid_on, current_date); end if;
      if new.status = 'Release Pending' and 'line_paid' <> all (v_skipped) then new.line_paid_on := coalesce(new.line_paid_on, current_date); end if;
    end if;
    if new.status = 'Released'  then new.cleared_on := coalesce(new.cleared_on, current_date); end if;
    if new.status = 'Delivered' then new.delivered_at := coalesce(new.delivered_at, now()); end if;
    if new.status = 'Invoiced'  then new.invoiced_at := coalesce(new.invoiced_at, now()); end if;
    if new.status = 'Closed'    then new.closed_at := coalesce(new.closed_at, now()); end if;
    if tg_op = 'UPDATE' and new.status < old.status then
      if new.status < 'Closed'    then new.closed_at := null; end if;
      if new.status < 'Invoiced'  then new.invoiced_at := null; end if;
      if new.status < 'Delivered' then new.delivered_at := null; end if;
      if new.status < 'Released'  then new.cleared_on := null; end if;
      if old.status = 'Release Pending' then new.line_paid_on := null; end if;
      if new.status < 'Clearance in Progress' then new.duty_paid_on := null; end if;
      if new.status < 'Assessment Completed' then new.boe_assessed_on := null; end if;
      if new.status < 'Documentation in Progress' then
        new.boe_submitted_on := null; new.permits_applied_on := null; new.permits_approved_on := null;
      end if;
    end if;
  else
    -- A date was entered or taken out: the stage follows.
    v_new := to_jsonb(new);
    -- The furthest step that is done carries the stage. Taking its date out moves the file back.
    select max(x.moves_to) into v_top from public.work_steps x
     where x.moves_to <= new.status and not x.archived and v_old ->> x.date_column is not null;
    v_back := exists (select 1 from public.work_steps x where x.moves_to = v_top and not x.archived
                        and v_old ->> x.date_column is not null and v_new ->> x.date_column is null)
      or (new.status = 'Release Pending' and v_old ->> 'line_paid_on' is not null and new.line_paid_on is null);
    if v_back then new.status := 'Documentation in Progress'; end if;
    for w in select * from public.work_steps x where x.moves_to is not null and not x.archived order by x.position loop
      if v_new ->> w.date_column is not null and w.moves_to > new.status
         and (v_back or v_old ->> w.date_column is null) then
        new.status := w.moves_to;
      end if;
    end loop;
    -- Duty and shipping line are both settled, in whichever order: only the release is left.
    if new.status between 'Assessment Completed' and 'Clearance in Progress' and new.line_paid_on is not null
       and (new.duty_paid_on is not null or 'duty_paid' = any (v_skipped))
       and (v_back or v_old ->> 'line_paid_on' is null or (v_old ->> 'duty_paid_on' is null and new.duty_paid_on is not null)) then
      new.status := 'Release Pending';
    end if;
  end if;

  -- Statuses that follow from the dates.
  if new.permits_approved_on is not null and coalesce(new.permit_status, 'Submitted') = 'Submitted' then new.permit_status := 'Approved'; end if;
  if new.permits_applied_on is not null and new.permit_status is null then new.permit_status := 'Submitted'; end if;
  if new.exemption_approved_on is not null and coalesce(new.exemption_status, 'Submitted') = 'Submitted' then new.exemption_status := 'Approved'; end if;
  if new.exemption_applied_on is not null and new.exemption_status is null then new.exemption_status := 'Submitted'; end if;
  if new.boe_assessed_on is not null and coalesce(new.boe_status, 'Submitted') = 'Submitted' then new.boe_status := 'Assessed'; end if;
  if new.boe_submitted_on is not null and new.boe_status is null then new.boe_status := 'Submitted'; end if;

  -- Waiting on someone: the clock starts and stops by itself.
  if new.waiting_on is null then
    new.blocked_at := null; new.blocked_reason := null;
  elsif tg_op = 'INSERT' or old.waiting_on is null then
    new.blocked_at := now();
  else
    new.blocked_at := old.blocked_at;
  end if;

  -- Next step and next action.
  new.next_step := private.next_step(new, v_skipped);
  if new.next_step is null or new.status = 'Closed' then
    new.next_step := null; new.next_action := null; new.next_action_due := null; new.next_action_auto := true;
  elsif new.next_action_auto then
    if tg_op = 'INSERT' or new.next_action is null or new.next_step is distinct from old.next_step then
      select * into v_step from public.work_steps x where x.key = new.next_step;
      new.next_action := v_step.action;
      new.next_action_due := case
        when v_register then null                                  -- old files: no invented deadlines
        when new.next_step = 'arrived' and new.eta is not null then greatest(new.eta + 1, current_date + 1)::timestamptz
        else now() + make_interval(hours => v_step.due_hours) end;
      new.next_action_owner_id := coalesce(new.assigned_officer_id, new.next_action_owner_id);
    elsif new.assigned_officer_id is distinct from old.assigned_officer_id then
      new.next_action_owner_id := new.assigned_officer_id;
    end if;
  end if;

  if tg_op = 'UPDATE' and me is not null then new.last_activity_at := now(); end if;
  return new;
end $$;

-- Statuses that come from other records: duty requested, truck booked, truck on the road, invoice being prepared.
create function private.follow_on(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.shipments;
  v_road boolean;
  v_to public.shipment_status;
  v_why text;
begin
  select * into s from public.shipments x where x.id = p_id;
  if s.archived then return; end if;
  -- Transport and warehouse files have no customs clearance to wait for.
  v_road := s.status >= 'Released' or s.service_type in ('Transport', 'Warehouse');

  if s.status = 'Assessment Completed' and s.duty_paid_on is null then
    select 'Payment Pending', format('Duty payment requested: %s %s to %s', p.currency, p.amount, p.payee) into v_to, v_why
      from public.payment_requests p where p.shipment_id = s.id and not p.archived and p.payee_type = 'Customs'
       and p.status in ('Submitted', 'Approved') order by p.created_at desc limit 1;
  elsif v_road and s.status < 'In Transit' then
    select case when j.status = 'Planned' then 'Transport Arranged' else 'In Transit' end::public.shipment_status,
           case when j.status = 'Planned' then 'Truck booked: ' else 'Truck on the road: ' end || concat_ws(', ', j.transporter, j.truck_no)
      into v_to, v_why
      from public.transport_jobs j where j.shipment_id = s.id and not j.archived and j.status <> 'Cancelled'
     order by (j.status = 'Planned'), j.created_at desc limit 1;
    if v_to is null and s.trucks_received_on is not null then
      v_to := 'Transport Arranged'; v_why := 'Trucks received on ' || to_char(s.trucks_received_on, 'DD/MM/YYYY');
    end if;
  elsif s.status = 'Delivered' then
    select 'Invoicing Pending', 'Invoice ' || i.invoice_no || ' is being prepared' into v_to, v_why
      from public.invoices i where i.shipment_id = s.id and not i.archived and i.status = 'Draft' order by i.created_at desc limit 1;
  end if;

  if v_to > s.status then
    update public.shipments x set status = v_to, status_note = v_why where x.id = s.id;
  end if;
end $$;

-- The other record may have been there first, so look again when a file moves forward. Moving back is left alone.
create function private.after_status_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.follow_on(new.id);
  elsif new.status > old.status or (new.trucks_received_on is not null and old.trucks_received_on is null) then
    perform private.follow_on(new.id);
  end if;
  return null;
end $$;
create trigger o_follow_on after insert or update on public.shipments
  for each row execute function private.after_status_change();

create or replace function private.after_file_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.shipments;
  v_papers constant public.document_type[] := '{Bill of Lading,AWB,Waybill,Commercial Invoice,Packing List}';
  v_in boolean;
  v_left text;
  v_day date;
  v_proof uuid;
begin
  if new.shipment_id is null then return null; end if;
  if tg_table_name = 'shipment_steps' and pg_trigger_depth() > 1 then return null; end if;   -- came from the file itself
  select * into s from public.shipments x where x.id = new.shipment_id;

  if tg_table_name = 'documents' then
    -- The customer's papers: some are in and some are missing, or all of them are in.
    if s.status in ('New', 'Documents Pending') and new.doc_type = any (v_papers) then
      select bool_or(t.got), string_agg(t.doc_type::text, ', ' order by t.doc_type) filter (where not t.got) into v_in, v_left
        from (select d.doc_type, bool_or(d.status in ('Received', 'Verified')) as got from public.documents d
               where d.shipment_id = s.id and not d.archived and d.doc_type = any (v_papers) group by d.doc_type) t;
      if v_in and (v_left is null or s.status = 'New') then
        update public.shipments x set
          status = case when v_left is null then 'Documentation in Progress' else 'Documents Pending' end::public.shipment_status,
          status_note = case when new.status in ('Received', 'Verified') and not new.archived then new.doc_type || ' received. ' else '' end
                        || coalesce('Still missing: ' || v_left, 'No customer paper is missing'),
          status_evidence_id = case when new.status in ('Received', 'Verified') and new.file_path is not null and not new.archived then new.id end
         where x.id = s.id;
      end if;
    end if;

  elsif tg_table_name = 'containers' then
    -- Every container has left the port: customs cleared.
    if s.cleared_on is null and new.gated_out_at is not null and s.service_type in ('Import', 'Export') then
      select max(c.gated_out_at)::date into v_day from public.containers c
       where c.shipment_id = s.id and not c.archived having bool_and(c.gated_out_at is not null);
      if v_day is not null then update public.shipments x set cleared_on = v_day, status_note = 'Every container has left the port, last one ' || new.container_no where x.id = s.id; end if;
    end if;

  elsif tg_table_name = 'transport_jobs' then
    -- Enough delivered trucks for every container: delivered.
    if s.delivered_at is null and new.status = 'Delivered' then
      select max(j.delivered_at)::date into v_day from public.transport_jobs j
       where j.shipment_id = s.id and not j.archived and j.status <> 'Cancelled'
      having bool_and(j.status = 'Delivered')
         and count(*) >= (select count(*) from public.containers c where c.shipment_id = s.id and not c.archived);
      if v_day is not null then
        select d.id into v_proof from public.documents d
         where d.id = new.pod_doc_id and d.shipment_id = s.id and d.file_path is not null and not d.archived;
        update public.shipments x set delivered_at = v_day, status_evidence_id = v_proof,
               status_note = 'Every truck has delivered, last one ' || coalesce(new.truck_no, new.transporter) where x.id = s.id;
      end if;
    end if;

  elsif tg_table_name = 'payment_requests' then
    -- The last open request to Customs or the line is paid: duty paid / line paid.
    if new.status = 'Paid' and tg_op = 'UPDATE' and old.status is distinct from new.status
       and not exists (select 1 from public.payment_requests p where p.shipment_id = s.id and p.payee_type = new.payee_type
                         and p.status in ('Draft', 'Submitted', 'Approved') and not p.archived) then
      if new.payee_type = 'Customs' and s.duty_paid_on is null then
        update public.shipments x set duty_paid_on = current_date,
               status_note = format('Payment to %s recorded as paid: %s %s', new.payee, new.currency, new.amount) where x.id = s.id;
      elsif new.payee_type = 'Shipping Line' and s.line_paid_on is null then
        update public.shipments x set line_paid_on = current_date,
               status_note = format('Payment to %s recorded as paid: %s %s', new.payee, new.currency, new.amount) where x.id = s.id;
      end if;
    end if;

  elsif tg_table_name = 'invoices' then
    if s.invoiced_at is null and new.status <> 'Draft' and s.status < 'Invoiced'
       and s.status >= (case when s.service_type in ('Import', 'Export') then 'Released' else 'Delivered' end)::public.shipment_status then
      update public.shipments x set invoiced_at = now(), status_note = 'Invoice ' || new.invoice_no || ' issued' where x.id = s.id;
    end if;

  elsif tg_table_name = 'shipment_steps' then
    null;                                       -- the touch below works out the next step again
  end if;

  if tg_table_name in ('payment_requests', 'transport_jobs', 'invoices') then perform private.follow_on(s.id); end if;

  if public.current_profile_id() is not null then
    update public.shipments x set last_activity_at = now() where x.id = s.id;
  end if;
  return null;
end $$;

-- ── History ───────────────────────────────────────────────────────────────
-- Two changes in one save each keep their own time, so they stay in order.
create or replace function private.milestone_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.current_profile_id();
begin
  if me is not null then
    new.changed_by := me;
    new.changed_at := clock_timestamp();
  end if;
  return new;
end $$;

create or replace function private.log_status_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_why jsonb;
begin
  if current_setting('connex.skip_milestone', true) = 'on' then return null; end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return null; end if;
  v_why := nullif(current_setting('connex.why_' || replace(new.id::text, '-', ''), true), '')::jsonb;
  if tg_op = 'INSERT' then
    insert into public.milestones (shipment_id, status_from, status_to, changed_at, note, evidence_file_id)
    values (new.id, null, new.status, new.created_at, v_why ->> 'note', (v_why ->> 'file')::uuid);
  else
    insert into public.milestones (shipment_id, status_from, status_to, changed_at, note, evidence_file_id)
    values (new.id, old.status, new.status, clock_timestamp(), v_why ->> 'note', (v_why ->> 'file')::uuid);
  end if;
  return null;
end $$;

create or replace function private.milestone_needs_proof()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;                    -- system / service role
  if tg_op = 'UPDATE' then raise exception 'The status history cannot be changed'; end if;
  new.note := nullif(trim(new.note), '');
  if new.note is null and new.evidence_file_id is null and (new.status_from is not null or new.status_to <> 'New') then
    raise exception 'Say why the status changes: write a note or add a file';
  end if;
  if new.evidence_file_id is not null and not exists (select 1 from public.documents d
       where d.id = new.evidence_file_id and d.shipment_id = new.shipment_id and d.file_path is not null and not d.archived) then
    raise exception 'The evidence must be a paper on this file';
  end if;
  return new;
end $$;

-- Moves a file with a note or a file. The reason travels with the change, like everywhere else.
create function public.advance_shipment(
  p_shipment_id uuid,
  p_status public.shipment_status,
  p_note text default null,
  p_evidence_file_id uuid default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_from public.shipment_status; v_id uuid;
begin
  select s.status into v_from from public.shipments s where s.id = p_shipment_id for update;
  if not found then raise exception 'Shipment % not found', p_shipment_id; end if;
  if v_from = p_status then raise exception 'Shipment is already at %', p_status; end if;
  update public.shipments set status = p_status, status_note = p_note, status_evidence_id = p_evidence_file_id where id = p_shipment_id;
  select m.id into v_id from public.milestones m
   where m.shipment_id = p_shipment_id and m.status_to = p_status order by m.changed_at desc limit 1;
  return v_id;
end $$;

-- ── Same access as before ─────────────────────────────────────────────────
revoke all on public.open_shipments_overview, public.shipment_facts from public, anon, authenticated, service_role;
grant select on public.open_shipments_overview, public.shipment_facts to authenticated, service_role;
revoke execute on function public.status_stage(public.shipment_status), public.advance_shipment(uuid, public.shipment_status, text, uuid) from public, anon;
grant execute on function public.status_stage(public.shipment_status), public.advance_shipment(uuid, public.shipment_status, text, uuid) to authenticated, service_role;

-- Open files take the finer status when a duty request, a truck or a draft invoice is already there,
-- and the next step is worked out again.
do $$
declare v uuid;
begin
  for v in select s.id from public.shipments s where not s.archived and s.status < 'Invoiced' loop
    perform private.follow_on(v);
    update public.shipments set status = status where id = v;
  end loop;
end $$;
