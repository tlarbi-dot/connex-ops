-- "Drop a folder" is for everybody who works in the app. A viewer still only reads.
-- The drop opens a new file completely. Opening or changing a file by hand keeps the rules of each role.

create or replace function public.can_work(p_area text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_role text := public.current_role_name()::text;
begin
  if v_role is null or v_role = 'Viewer' then return false; end if;
  return case v_role
    when 'Documentation Officer'    then p_area in ('file', 'papers', 'check_papers', 'drop')
    when 'Customer Service Officer' then p_area in ('file', 'papers', 'customers', 'drop')
    when 'Field Clerk'              then p_area in ('papers', 'field', 'drop')
    when 'Invoicing Officer'        then p_area in ('file', 'costs', 'drop')
    else true end;                                                  -- everyone else: as before
end $$;

create or replace function private.role_file_parts()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_role text := public.current_role_name()::text; v_parts text[] := private.file_parts(v_role); v_no text;
begin
  if auth.uid() is null or v_parts is null or pg_trigger_depth() > 1 then return new; end if;
  if coalesce(current_setting('connex.drop', true), '') = 'on' then return new; end if;                -- intake_save has its own check
  select string_agg(replace(n.key, '_', ' '), ', ' order by n.key) into v_no
    from jsonb_each(to_jsonb(new)) n
   where n.key <> 'margin' and n.key <> all (v_parts) and n.value is distinct from to_jsonb(old) -> n.key;
  if v_no is not null then raise exception 'Your role (%) cannot change this on a file: %', v_role, v_no; end if;
  return new;
end $$;

-- Runs with its own rights, because a Field Clerk cannot read customers and files, which hold prices.
create or replace function public.intake_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_allowed constant text[] := array['mode', 'regime', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage',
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
    insert into public.shipments (customer_id, service_type, mode, file_ref, assigned_officer_id, desk_lead_id)
    values (v_customer, (p ->> 'service_type')::public.service_type, (v_file ->> 'mode')::public.transport_mode, '',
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
end $$;
