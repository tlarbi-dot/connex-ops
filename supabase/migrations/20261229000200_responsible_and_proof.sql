-- CONNEX ERP · 11 · Who is responsible, what happens next, and proof of every status change
-- 1. Every new file has one officer and one supervising desk lead, and neither can be removed later.
-- 2. Every open file always has a next action, a person and a due date.
-- 3. Every status change carries a note or a file. Changes the system makes by itself say what caused them.
-- Nothing is removed. Files already in the system are not rewritten.

-- A reason and a file that travel with a change to a shipment. The database moves them to the
-- status history (milestones) and leaves these two columns empty again.
alter table public.shipments add column status_note text, add column status_evidence_id uuid;
comment on column public.shipments.status_note is 'Always empty when read. Send it with a change that moves the status: it is kept in milestones.note.';
comment on column public.shipments.status_evidence_id is 'Always empty when read. Send it with a change that moves the status: it is kept in milestones.evidence_file_id.';

-- ── 1 and 2. People and next action ───────────────────────────────────────
create function private.file_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.current_profile_id();
  -- Old files from the Excel register may come in without people. Only a manager can import.
  v_register boolean := tg_op = 'INSERT' and new.register_no is not null and (me is null or public.is_manager());
  v_leads uuid[];
begin
  -- The desk lead can be left out when there is only one possible choice.
  if new.desk_lead_id is null and (tg_op = 'INSERT' or old.desk_lead_id is null) then
    select array_agg(p.id) into v_leads from public.profiles p
     where p.role = 'Desk Lead' and p.active and not p.archived
       and p.desk = (case when new.service_type in ('Export', 'Transport') then 'Export & Transport' else new.service_type::text end)::public.desk;
    if cardinality(v_leads) = 1 then new.desk_lead_id := v_leads[1]; end if;
  end if;

  if me is not null then
    if tg_op = 'INSERT' and not v_register then
      if new.assigned_officer_id is null then raise exception 'Choose the officer who handles this file'; end if;
      if new.desk_lead_id is null then raise exception 'Choose the desk lead who supervises this file'; end if;
    elsif tg_op = 'UPDATE' then
      if new.assigned_officer_id is null and old.assigned_officer_id is not null then
        raise exception 'Every file needs an officer. Choose another one instead of removing them';
      elsif new.desk_lead_id is null and old.desk_lead_id is not null then
        raise exception 'Every file needs a desk lead. Choose another one instead of removing them';
      end if;
    end if;
    if new.desk_lead_id is not null and (tg_op = 'INSERT' or new.desk_lead_id is distinct from old.desk_lead_id)
       and not exists (select 1 from public.profiles p where p.id = new.desk_lead_id and p.active and not p.archived
                         and p.role in ('Desk Lead', 'Operations Manager', 'Managing Director')) then
      raise exception 'The desk lead must be a Desk Lead, the Operations Manager or the Managing Director';
    end if;
  end if;

  -- Runs after shipment_autopilot, which sets the next action from the next step.
  if new.status <> 'Closed' then
    new.next_action := coalesce(nullif(trim(new.next_action), ''), 'Check this file and decide what happens next');
    new.next_action_owner_id := coalesce(new.next_action_owner_id, new.assigned_officer_id, new.desk_lead_id, me);
    new.next_action_due := coalesce(new.next_action_due, now() + make_interval(hours =>
      coalesce((select w.due_hours from public.work_steps w where w.key = new.next_step), 24)));
  end if;

  -- Keep the reason for log_status_change, which runs once the file is saved. Each file has its own.
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    perform set_config('connex.why_' || replace(new.id::text, '-', ''), jsonb_build_object(
      'note', coalesce(nullif(trim(new.status_note), ''), case when v_register then 'From the Excel register, file ' || new.register_no end),
      'file', new.status_evidence_id)::text, true);
  end if;
  new.status_note := null;
  new.status_evidence_id := null;
  return new;
end $$;
create trigger e_file_rules before insert or update on public.shipments
  for each row execute function private.file_rules();

-- ── 3. Proof of every status change ───────────────────────────────────────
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
    insert into public.milestones (shipment_id, status_from, status_to, note, evidence_file_id)
    values (new.id, old.status, new.status, v_why ->> 'note', (v_why ->> 'file')::uuid);
  end if;
  return null;
end $$;

-- The history itself refuses a change without proof, whichever way it was made, and cannot be rewritten.
create function private.milestone_needs_proof()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;                    -- system / service role
  if tg_op = 'UPDATE' then raise exception 'The status history cannot be changed'; end if;
  new.note := nullif(trim(new.note), '');
  if new.note is null and new.evidence_file_id is null and (new.status_from is not null or new.status_to <> 'Opened') then
    raise exception 'Say why the status changes: write a note or add a file';
  end if;
  if new.evidence_file_id is not null and not exists (select 1 from public.documents d
       where d.id = new.evidence_file_id and d.shipment_id = new.shipment_id and d.file_path is not null and not d.archived) then
    raise exception 'The evidence must be a paper on this file';
  end if;
  return new;
end $$;
create trigger e_milestone_proof before insert or update on public.milestones
  for each row execute function private.milestone_needs_proof();

-- What moves a file by itself now says so. Only the reasons are new in this function.
create or replace function private.after_file_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.shipments;
  v_free integer;
  v_day date;
  v_proof uuid;
begin
  if new.shipment_id is null then return null; end if;
  if tg_table_name = 'shipment_steps' and pg_trigger_depth() > 1 then return null; end if;   -- came from the file itself
  select * into s from public.shipments x where x.id = new.shipment_id;

  if tg_table_name = 'documents' then
    -- The first customer paper is in: work on the documents has started.
    if s.status = 'Opened' and new.status in ('Received', 'Verified')
       and new.doc_type in ('Bill of Lading', 'AWB', 'Waybill', 'Commercial Invoice', 'Packing List') then
      update public.shipments x set status = 'Documentation', status_note = new.doc_type || ' received',
             status_evidence_id = case when new.file_path is not null and not new.archived then new.id end where x.id = s.id;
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
        update public.shipments x set line_paid_on = current_date where x.id = s.id;
      end if;
    end if;

  elsif tg_table_name = 'invoices' then
    if s.invoiced_at is null and new.status <> 'Draft' and s.status in ('Released', 'Delivered') then
      update public.shipments x set invoiced_at = now(), status_note = 'Invoice ' || new.invoice_no || ' issued' where x.id = s.id;
    end if;

  elsif tg_table_name = 'shipment_steps' then
    null;                                       -- the touch below works out the next step again
  end if;

  if public.current_profile_id() is not null then
    update public.shipments x set last_activity_at = now() where x.id = s.id;
  end if;
  return null;
end $$;

-- A dropped folder brings the officer, the desk lead and the reason with it. The rest is unchanged.
create or replace function public.intake_save(p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_allowed constant text[] := array['mode', 'regime', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage',
    'port_of_loading', 'port_of_discharge', 'etd', 'eta', 'ata', 'shipper', 'cargo_description', 'hs_codes', 'packages',
    'weight_kg', 'declaration_no', 'container_spec', 'permit_agencies', 'assigned_officer_id', 'desk_lead_id', 'pre_alert_on',
    'permits_applied_on', 'permits_approved_on', 'boe_submitted_on', 'boe_assessed_on', 'duty_paid_on', 'cleared_on', 'delivered_at'];
  v_file jsonb; v_id uuid := (p ->> 'shipment_id')::uuid; v_customer uuid := (p ->> 'customer_id')::uuid;
  s public.shipments; r public.shipments; d jsonb; k jsonb; v_doc uuid; v_ref text;
  n_docs int := 0; n_skipped int := 0; n_containers int := 0; v_payment uuid; v_docs uuid[] := '{}';
begin
  select coalesce(jsonb_object_agg(f.key, f.value), '{}') into v_file
    from jsonb_each(coalesce(p -> 'file', '{}')) f where f.key = any (v_allowed);

  if v_id is null then
    if v_customer is null then
      insert into public.customers (name) values (trim(p ->> 'new_customer')) returning id into v_customer;
    end if;
    insert into public.shipments (customer_id, service_type, mode, file_ref, assigned_officer_id, desk_lead_id)
    values (v_customer, (p ->> 'service_type')::public.service_type, (v_file ->> 'mode')::public.transport_mode, '',
            (v_file ->> 'assigned_officer_id')::uuid, (v_file ->> 'desk_lead_id')::uuid)
    returning id into v_id;
  end if;

  select * into s from public.shipments x where x.id = v_id and not x.archived for update;
  if not found then raise exception 'That file no longer exists'; end if;
  r := jsonb_populate_record(s, v_file);
  update public.shipments x set
    mode = r.mode, regime = r.regime, bl_or_awb_no = r.bl_or_awb_no, shipping_line_or_airline = r.shipping_line_or_airline,
    vessel_or_flight = r.vessel_or_flight, voyage = r.voyage, port_of_loading = r.port_of_loading,
    port_of_discharge = r.port_of_discharge, etd = r.etd, eta = r.eta, ata = r.ata, shipper = r.shipper,
    cargo_description = r.cargo_description, hs_codes = r.hs_codes, packages = r.packages, weight_kg = r.weight_kg,
    declaration_no = r.declaration_no, container_spec = r.container_spec, permit_agencies = r.permit_agencies,
    assigned_officer_id = r.assigned_officer_id, pre_alert_on = r.pre_alert_on,
    permits_applied_on = r.permits_applied_on, permits_approved_on = r.permits_approved_on,
    boe_submitted_on = r.boe_submitted_on, boe_assessed_on = r.boe_assessed_on, duty_paid_on = r.duty_paid_on,
    cleared_on = r.cleared_on, delivered_at = r.delivered_at, desk_lead_id = r.desk_lead_id,
    -- The papers are the evidence when their dates move the file.
    status_note = (select 'From the papers: ' || left(string_agg(q ->> 'file_name', ', '), 400)
                     from jsonb_array_elements(coalesce(p -> 'documents', '[]')) q)
   where x.id = v_id returning x.file_ref into v_ref;

  for k in select * from jsonb_array_elements(coalesce(p -> 'containers', '[]')) loop
    insert into public.containers as c (shipment_id, container_no, size_type, seal_no)
    values (v_id, k ->> 'container_no', k ->> 'size_type', k ->> 'seal_no')
    on conflict (shipment_id, container_no) where not archived
    do update set size_type = coalesce(c.size_type, excluded.size_type), seal_no = coalesce(c.seal_no, excluded.seal_no);
    n_containers := n_containers + 1;
  end loop;

  for d in select * from jsonb_array_elements(coalesce(p -> 'documents', '[]')) loop
    v_doc := null;
    -- The same paper dropped twice is kept once.
    select x.id into v_doc from public.documents x
     where x.shipment_id = v_id and not x.archived and x.sha256 = nullif(d ->> 'sha256', '') limit 1;
    if v_doc is not null then
      n_skipped := n_skipped + 1;
    elsif d ->> 'file_path' is null then
      raise exception 'The paper % was not uploaded', d ->> 'file_name';
    else
      update public.documents x set file_path = d ->> 'file_path', file_name = d ->> 'file_name', file_size = (d ->> 'file_size')::int,
             sha256 = d ->> 'sha256', extracted = d -> 'extracted', status = 'Received', received_at = now(),
             uploaded_by = public.current_profile_id()
       where x.id = (select m.id from public.documents m where m.shipment_id = v_id and not m.archived and m.status = 'Missing'
                       and m.file_path is null and m.doc_type = (d ->> 'doc_type')::public.document_type order by m.created_at limit 1)
      returning x.id into v_doc;
      if v_doc is null then
        insert into public.documents (shipment_id, doc_type, file_path, file_name, file_size, sha256, extracted, status, received_at, uploaded_by)
        values (v_id, (d ->> 'doc_type')::public.document_type, d ->> 'file_path', d ->> 'file_name', (d ->> 'file_size')::int,
                d ->> 'sha256', d -> 'extracted', 'Received', now(), public.current_profile_id())
        returning id into v_doc;
      end if;
      n_docs := n_docs + 1;
    end if;
    v_docs := v_docs || v_doc;
  end loop;

  -- The same duty is asked for once, even when the folder is dropped again.
  if p -> 'payment' ->> 'amount' is not null and not exists (select 1 from public.payment_requests x where x.shipment_id = v_id and not x.archived and x.status <> 'Rejected'
       and x.payee_type::text = p -> 'payment' ->> 'payee_type' and x.amount = (p -> 'payment' ->> 'amount')::numeric) then
    insert into public.payment_requests (shipment_id, payee, payee_type, amount, currency, supporting_doc_id, priority, status, consequence_if_late)
    values (v_id, p -> 'payment' ->> 'payee', (p -> 'payment' ->> 'payee_type')::public.payee_type, (p -> 'payment' ->> 'amount')::numeric,
            coalesce(p -> 'payment' ->> 'currency', 'GHS'), v_docs[(p -> 'payment' ->> 'document')::int + 1], 'High', 'Draft',
            p -> 'payment' ->> 'consequence')
    returning id into v_payment;
  end if;

  -- Remember the name on the papers for next time.
  if nullif(trim(p ->> 'alias'), '') is not null then
    update public.customers c set aliases = c.aliases || upper(trim(p ->> 'alias'))
     where c.id = (select x.customer_id from public.shipments x where x.id = v_id)
       and not (upper(trim(p ->> 'alias')) = any (c.aliases)) and upper(c.name) <> upper(trim(p ->> 'alias'));
  end if;

  return jsonb_build_object('id', v_id, 'file_ref', v_ref, 'documents', n_docs, 'already_there', n_skipped,
                            'containers', n_containers, 'payment', v_payment);
end $$;
