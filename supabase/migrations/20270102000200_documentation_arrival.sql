-- Documentation compares files with ICUMS, so it may also fill in the arrival date and add containers.
-- Changing a container, recording it out of the port, trucks and the warehouse stay with the roles that had them.
create or replace function private.file_parts(p_role text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_role
    when 'Documentation Officer' then array[
      'mode', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage', 'port_of_loading', 'port_of_discharge', 'eta', 'ata', 'etd',
      'cargo_description', 'hs_codes', 'packages', 'weight_kg', 'shipper', 'container_spec', 'regime',
      'permits', 'permit_agencies', 'permits_applied_on', 'permits_approved_on', 'permit_status',
      'exemption_applied_on', 'exemption_approved_on', 'exemption_status',
      'declaration_no', 'boe_submitted_on', 'boe_assessed_on', 'boe_status',
      'do_no', 'do_valid_until', 'ucl_on', 'ucl_cleared_on', 'icums_status', 'icums_checked_at']
    when 'Customer Service Officer' then '{}'::text[]
    when 'Field Clerk' then '{}'::text[]
    when 'Invoicing Officer' then array['estimated_cost', 'actual_cost', 'invoiced_amount', 'invoiced_at', 'invoice_sent_on', 'operation_date']
  end::text[] || case when p_role in ('Documentation Officer', 'Customer Service Officer', 'Field Clerk', 'Invoicing Officer') then array['next_action', 'next_action_owner_id', 'next_action_due', 'delay_reason', 'waiting_on', 'blocked_reason',
               'status_note', 'status_evidence_id', 'delay_cargo', 'delay_permits', 'delay_customs', 'delay_line', 'delay_terminal', 'delay_clearance', 'delay_money'] end
$$;

create or replace function public.can_work(p_area text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_role text := public.current_role_name()::text;
begin
  if v_role is null or v_role = 'Viewer' then return false; end if;
  return case v_role
    when 'Documentation Officer'    then p_area in ('file', 'papers', 'check_papers', 'drop', 'costs', 'add_box')
    when 'Customer Service Officer' then p_area in ('file', 'papers', 'customers', 'drop', 'costs')
    when 'Field Clerk'              then p_area in ('papers', 'field', 'drop')
    when 'Invoicing Officer'        then p_area in ('file', 'costs', 'drop')
    else true end;                                                  -- everyone else: as before
end $$;

alter policy "Active staff add" on public.containers with check (
  (select public.can_work('field'))
  or ((select public.can_work('add_box')) and released_at is null and gated_out_at is null and empty_returned_at is null and demurrage_cost is null and detention_cost is null));
