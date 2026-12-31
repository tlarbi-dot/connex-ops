-- The cash flow forecast: the CIF value of a file, the assumptions (rates and who we pay what for) and who may open the page.
alter table public.shipments add column cif_value numeric(14,2) check (cif_value >= 0);
comment on column public.shipments.cif_value is 'CIF value of the cargo in GHS. Fees that are a part of it, such as FDA, are worked out from it';

-- Documentation has the invoice in hand, so it may fill it in. Everything else in this list is as before.
create or replace function private.file_parts(p_role text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_role
    when 'Documentation Officer' then array[
      'mode', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage', 'port_of_loading', 'port_of_discharge', 'eta', 'ata', 'etd',
      'cargo_description', 'hs_codes', 'packages', 'weight_kg', 'cif_value', 'shipper', 'container_spec', 'regime',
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

-- A Field Clerk sees no amounts, so not this one either.
create or replace function public.field_files(p_id uuid default null)
returns setof public.shipments language sql stable security definer rows 1 set search_path = '' as $$
  select (jsonb_populate_record(s, '{"quoted_amount":null,"estimated_cost":null,"actual_cost":null,"invoiced_amount":null,"margin":null,"cif_value":null}')).*
    from public.shipments s
   where (select public.current_role_name()::text = 'Field Clerk') and (p_id is null or s.id = p_id)
$$;

insert into public.settings (key, value, description) values
  ('forecast.assumptions', '{}', 'Cash flow forecast: rate, timing and payee of every charge, and which charges we pay for which customer.'),
  ('access.forecast', '{"people": []}', 'Who may open the Cash flow forecast, next to the Managing Director.')
on conflict (key) do nothing;

-- The rates of the forecast are prices: hidden from Field Clerks like all other prices.
alter policy "Active staff read" on public.settings using (
  (select public.is_active_user()) and (key not like 'forecast.%' or (select public.can_see_prices())));
