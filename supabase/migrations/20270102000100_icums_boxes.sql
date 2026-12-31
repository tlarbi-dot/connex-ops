-- What ICUMS shows about a shipment and the file had no box for yet: the delivery order and the uncleared cargo list (UCL).
alter table public.shipments
  add column do_no text,
  add column do_valid_until date,
  add column ucl_on date,
  add column ucl_cleared_on date,
  add column icums_status text,
  add column icums_checked_at timestamptz;
comment on column public.shipments.do_no is 'Number of the delivery order';
comment on column public.shipments.ucl_on is 'Put on the uncleared cargo list (UCL) of Customs';
comment on column public.shipments.icums_status is 'The current status ICUMS showed when somebody last compared the file with it';

-- Documentation may fill them in, like the other customs boxes. Everything else in this list is as before.
create or replace function private.file_parts(p_role text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_role
    when 'Documentation Officer' then array[
      'mode', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage', 'port_of_loading', 'port_of_discharge', 'eta', 'etd',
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
