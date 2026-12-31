-- The Shipment ID of a file (the column register_no).
-- 1. Everybody who opens a file must give it one, by hand or with a folder. Files that have none yet can get one later.
-- 2. It can be changed, not removed. Two files never have the same one (there was already a unique index).
-- 3. Until now "has a Shipment ID" meant "comes from the Excel register", which skips several checks.
--    Now the register is recognised by its own status column, so files opened by hand keep every check.

create function private.from_register(s public.shipments)
returns boolean language sql stable security definer set search_path = '' as $$
  select s.register_no is not null and s.register_status is not null and (public.current_profile_id() is null or public.is_manager())
$$;
comment on column public.shipments.register_no is 'Shipment ID. Given when the file is opened, or by the Excel register.';

-- Only the first test changed.
CREATE OR REPLACE FUNCTION private.shipment_autopilot()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := public.current_profile_id();
  v_register boolean := tg_op = 'INSERT' and private.from_register(new);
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
end $function$;

-- Only the first test changed.
CREATE OR REPLACE FUNCTION private.record_steps()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := public.current_profile_id();
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  v_new jsonb := to_jsonb(new);
  w record;
begin
  if tg_op = 'INSERT' and private.from_register(new) then return null; end if;   -- dates from the register
  for w in select x.key, x.date_column from public.work_steps x
            where new.service_type = any (x.services) and not x.archived loop
    if v_new ->> w.date_column is not null and v_old ->> w.date_column is null then
      insert into public.shipment_steps as t (shipment_id, step, completed_at, completed_by)
      values (new.id, w.key, now(), me)
      on conflict (shipment_id, step) do update set completed_at = now(), completed_by = me, skipped = false;
    elsif v_new ->> w.date_column is null and v_old ->> w.date_column is not null then
      update public.shipment_steps t set completed_at = null, completed_by = null
       where t.shipment_id = new.id and t.step = w.key;
    end if;
  end loop;
  return null;
end $function$;

-- Only the test for a new file changed.
CREATE OR REPLACE FUNCTION private.shipment_children()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_doc text; v_type public.document_type;
begin
  if tg_op = 'UPDATE' then
    if new.ata is not null and old.ata is null then
      update public.containers c set discharge_date = new.ata
       where c.shipment_id = new.id and c.discharge_date is null and not c.archived;
    end if;
  elsif public.current_profile_id() is not null and not private.from_register(new) then
    -- A new file starts with its list of expected papers.
    for v_doc in select jsonb_array_elements_text(coalesce(public.setting('expected_documents') -> new.service_type::text, '[]')) loop
      v_type := case when v_doc = 'Bill of Lading' and new.mode = 'Air' then 'AWB'
                     when v_doc = 'Bill of Lading' and new.mode = 'Road' then 'Waybill'
                     else v_doc end::public.document_type;
      insert into public.documents (shipment_id, doc_type, status) values (new.id, v_type, 'Missing');
    end loop;
  end if;
  return null;
end $function$;

-- Only the test for the Excel register changed.
CREATE OR REPLACE FUNCTION private.limit_quote()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := public.current_profile_id();
  v_new boolean := tg_op = 'INSERT';
  v_typed boolean; v_moved boolean; v_who uuid; v_pct numeric;
  v_old jsonb := '{}';
begin
  if private.limit_off() then return new; end if;
  -- Only this rule decides whose limit covers a quote.
  if v_new then new.quote_by := null; else new.quote_by := old.quote_by; end if;
  if not v_new and new.archived and not old.archived then
    perform private.drop_requests('{Quote,Invoice,Write-off,Due date}', new.id, null, null, null);
  end if;
  if coalesce(current_setting('connex.auto_price', true), '') = 'on' then new.quote_by := null; return new; end if;
  if v_new and private.from_register(new) then return new; end if;          -- the Excel register

  if v_new then
    v_typed := new.quoted_amount is not null; v_moved := false;
  else
    v_typed := (new.quoted_amount, new.currency, new.fx_rate) is distinct from (old.quoted_amount, old.currency, old.fx_rate);
    v_moved := (new.customer_id, new.container_spec) is distinct from (old.customer_id, old.container_spec)
               and new.invoiced_amount is null and new.status not in ('Invoiced', 'Closed');
    v_old := jsonb_build_object('quoted_amount', old.quoted_amount, 'currency', old.currency, 'fx_rate', old.fx_rate);
  end if;
  if not v_typed and not v_moved then return new; end if;
  if v_typed and not v_new then perform private.drop_requests('{Quote}', new.id, null, null, null); end if;
  if new.quoted_amount is null then new.quote_by := null; return new; end if;                        -- back to the price list

  v_pct := private.quote_discount(new);
  if v_typed and coalesce(v_pct, 0) <= 0 then new.quote_by := me; return new; end if;
  -- A higher quote than the one already agreed.
  if v_typed and not v_new and not v_moved and new.currency = old.currency and new.quoted_amount >= old.quoted_amount
     and (old.price_manual or new.quoted_amount = old.quoted_amount) then return new; end if;
  v_who := case when v_typed then me else new.quote_by end;
  if v_who is null or v_pct is null then return new; end if;
  if not private.above_limit('Quote', v_pct, v_who) then
    if v_typed then new.quote_by := me; end if;
    return new;
  end if;

  if private.is_invoiced(new) then
    raise exception 'This quote is % percent below the price list, which is above your limit, and the file is already invoiced', v_pct;
  end if;
  perform private.ask_limit('Quote', v_pct, v_who, new.customer_id, new.id, null, null, v_old,
    jsonb_build_object('quoted_amount', new.quoted_amount, 'currency', new.currency, 'fx_rate', new.fx_rate));
  if v_new or v_moved then
    new.quoted_amount := null; new.quote_by := null;                                                 -- the price list fills it in
  else
    new.quoted_amount := old.quoted_amount; new.currency := old.currency; new.fx_rate := old.fx_rate;
  end if;
  return new;
end $function$;

-- The rules of the Shipment ID are new; the rest is as it was.
CREATE OR REPLACE FUNCTION private.file_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := public.current_profile_id();
  -- Old files from the Excel register may come in without people. Only a manager can import.
  v_register boolean := tg_op = 'INSERT' and private.from_register(new);
  v_leads uuid[];
begin
  -- The desk lead can be left out when there is only one possible choice.
  if new.desk_lead_id is null and (tg_op = 'INSERT' or old.desk_lead_id is null) then
    select array_agg(p.id) into v_leads from public.profiles p
     where p.role = 'Desk Lead' and p.active and not p.archived
       and p.desk = (case when new.service_type in ('Export', 'Transport') then 'Export & Transport' else new.service_type::text end)::public.desk;
    if cardinality(v_leads) = 1 then new.desk_lead_id := v_leads[1]; end if;
  end if;

  if tg_op = 'INSERT' or new.register_no is distinct from old.register_no then
    new.register_no := nullif(upper(regexp_replace(new.register_no, '\s', '', 'g')), '');
  end if;

  if me is not null then
    if new.register_no is null and (tg_op = 'INSERT' or old.register_no is not null) then
      raise exception '%', case when tg_op = 'INSERT' then 'Type the Shipment ID of this file' else 'Every file keeps its Shipment ID. Type another one instead of removing it' end;
    elsif new.register_no !~ '^[A-Z0-9-]{1,30}$' and (tg_op = 'INSERT' or new.register_no is distinct from old.register_no) then
      raise exception 'A Shipment ID has only letters, numbers and dashes, 30 at most';
    end if;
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
end $function$;

-- The Shipment ID comes with the other boxes; the rest is as it was.
CREATE OR REPLACE FUNCTION public.intake_save(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_allowed constant text[] := array['register_no', 'mode', 'regime', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage',
    'port_of_loading', 'port_of_discharge', 'etd', 'eta', 'ata', 'shipper', 'cargo_description', 'hs_codes', 'packages',
    'weight_kg', 'declaration_no', 'container_spec', 'permit_agencies', 'assigned_officer_id', 'desk_lead_id', 'pre_alert_on',
    'permits_applied_on', 'permits_approved_on', 'boe_submitted_on', 'boe_assessed_on', 'duty_paid_on', 'cleared_on', 'delivered_at'];
  v_file jsonb; v_id uuid := (p ->> 'shipment_id')::uuid; v_customer uuid := (p ->> 'customer_id')::uuid;
  s public.shipments; r public.shipments; d jsonb; k jsonb; v_doc uuid; v_ref text;
  n_docs int := 0; n_skipped int := 0; n_containers int := 0; v_payment uuid; v_docs uuid[] := '{}';
  -- The boxes this role may change by hand. Null: all of them.
  v_parts text[] := private.file_parts(public.current_role_name()::text);
begin
  if not public.can_work('drop') then raise exception 'You do not have permission to do that.'; end if;
  if v_parts is not null and jsonb_array_length(coalesce(p -> 'documents', '[]')) = 0 then raise exception 'Add at least one paper'; end if;
  perform set_config('connex.drop', 'on', true);
  select coalesce(jsonb_object_agg(f.key, f.value), '{}') into v_file
    from jsonb_each(coalesce(p -> 'file', '{}')) f where f.key = any (v_allowed);

  if v_id is null then
    if v_customer is null then
      insert into public.customers (name) values (trim(p ->> 'new_customer')) returning id into v_customer;
    end if;
    insert into public.shipments (customer_id, service_type, mode, file_ref, register_no, assigned_officer_id, desk_lead_id)
    values (v_customer, (p ->> 'service_type')::public.service_type, (v_file ->> 'mode')::public.transport_mode, '', v_file ->> 'register_no',
            (v_file ->> 'assigned_officer_id')::uuid, (v_file ->> 'desk_lead_id')::uuid)
    returning id into v_id;
  end if;

  select * into s from public.shipments x where x.id = v_id and not x.archived for update;
  if not found then raise exception 'That file no longer exists'; end if;
  -- On a file that was already there, a role with its own part fills the empty boxes. What others wrote stays.
  if v_parts is not null and p ->> 'shipment_id' is not null then
    select coalesce(jsonb_object_agg(n.key, n.value), '{}') into v_file from jsonb_each(v_file) n
     where n.key = any (v_parts) or coalesce(to_jsonb(s) ->> n.key, '') in ('', '[]');
  end if;
  r := jsonb_populate_record(s, v_file);
  update public.shipments x set
    register_no = r.register_no, mode = r.mode, regime = r.regime, bl_or_awb_no = r.bl_or_awb_no, shipping_line_or_airline = r.shipping_line_or_airline,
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
  if p -> 'payment' ->> 'amount' is not null and public.can_work('payments') and not exists (select 1 from public.payment_requests x where x.shipment_id = v_id and not x.archived and x.status <> 'Rejected'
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

  perform set_config('connex.drop', 'off', true);
  return jsonb_build_object('id', v_id, 'file_ref', v_ref, 'documents', n_docs, 'already_there', n_skipped,
                            'containers', n_containers, 'payment', v_payment);
end $function$;

-- A waybill that is still a draft follows a new Shipment ID. Printed and signed ones stay as they are on paper.
CREATE OR REPLACE FUNCTION private.waybill_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_person boolean := public.current_profile_id() is not null;
begin
  -- One at a time per file, so that two waybills never get the same number.
  perform 1 from public.shipments s where s.id = new.shipment_id for no key update;
  if tg_op = 'INSERT' then
    if new.transport_job_id is not null and not exists (select 1 from public.transport_jobs j where j.id = new.transport_job_id and j.shipment_id = new.shipment_id) then
      raise exception 'That truck is not on this file';
    end if;
    new.status := 'Draft'; new.signed_doc_id := null;
    new := private.fill_waybill(new);
    new.waybill_no := private.waybill_number(new);
    return new;
  end if;

  if old.status = 'Draft' then select concat_ws(' / ', nullif(trim(s.register_no), ''), s.file_ref) into new.job_ref from public.shipments s where s.id = old.shipment_id;
  else new.job_ref := old.job_ref; end if;
  new.shipment_id := old.shipment_id; new.transport_job_id := old.transport_job_id;
  if old.status = 'Cancelled' and v_person then raise exception 'This waybill is cancelled. Make a new one'; end if;
  if old.status = 'Signed' then
    if new.status = 'Draft' or new.status = 'Printed' then new.status := 'Signed'; end if;
    if v_person and not public.is_manager() and to_jsonb(new) - '{updated_at,updated_by}'::text[] <> to_jsonb(old) - '{updated_at,updated_by}'::text[] then
      raise exception 'This waybill is signed. Only a manager can still change it';
    end if;
  end if;
  if new.archived and not old.archived and v_person and not public.is_manager() then raise exception 'Only a manager can archive a waybill'; end if;
  if new.signed_doc_id is distinct from old.signed_doc_id and new.signed_doc_id is not null
     and not exists (select 1 from public.documents d where d.id = new.signed_doc_id and d.shipment_id = new.shipment_id and d.file_path is not null and not d.archived) then
    raise exception 'The signed copy must be a paper on this file';
  end if;
  -- Another driver was typed: the phone and licence of the one before do not stay.
  if old.driver_name is not null and new.driver_name is distinct from old.driver_name then
    if new.driver_phone is not distinct from old.driver_phone then new.driver_phone := null; end if;
    if new.driver_id_no is not distinct from old.driver_id_no then new.driver_id_no := null; end if;
  end if;
  -- Another truck was typed: its driver, when we know them.
  if new.truck_no is distinct from old.truck_no and new.truck_no is not null then
    if new.driver_name is not distinct from old.driver_name
       and exists (select 1 from public.waybills b where upper(b.truck_no) = upper(new.truck_no) and b.id <> new.id and b.status <> 'Cancelled' and b.driver_name is not null) then
      new.driver_name := null; new.driver_phone := null; new.driver_id_no := null;
    end if;
    new := private.fill_waybill(new);
  end if;
  -- The number follows the date and the container until the paper is printed.
  if old.status = 'Draft' and (new.delivery_date, new.container_no, new.job_ref) is distinct from (old.delivery_date, old.container_no, old.job_ref) then new.waybill_no := private.waybill_number(new);
  else new.waybill_no := old.waybill_no; end if;
  return new;
end $function$;

create function private.shipment_id_waybills()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.waybills w set job_ref = null where w.shipment_id = new.id and w.status = 'Draft' and not w.archived;   -- waybill_rules writes it again
  return null;
end $$;
create trigger q_shipment_id_waybills after update of register_no on public.shipments
  for each row when (new.register_no is distinct from old.register_no) execute function private.shipment_id_waybills();
