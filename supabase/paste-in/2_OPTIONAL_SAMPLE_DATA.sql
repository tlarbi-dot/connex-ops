-- CONNEX ERP: SAMPLE DATA (fictional), for a TEST project only. Run it after file 1.
-- 5 sample files, 3 customers and 5 staff names. Do not run it in the project your team will really use.
begin;

-- CONNEX ERP · Sample data for testing (local / staging only — never run on production)
-- 5 sample staff, 3 sample customers, 5 sample shipments with containers, documents,
-- payment requests, costs, an invoice, a cash advance, a transport job, a warehouse receipt,
-- an exception and an action. Dates are relative to today so the alerts show.

do $$
declare
  p_ops uuid; p_lead uuid; p_imp uuid; p_exp uuid; p_fin uuid;
  c_agro uuid; c_pharma uuid; c_cocoa uuid;
  s1 uuid; s2 uuid; s3 uuid; s4 uuid; s5 uuid;
  k1 uuid; k2 uuid; k3 uuid;
  d_bl uuid; d_assess uuid; d_rcpt uuid;
  pr1 uuid; pr2 uuid;
  ex1 uuid; ca1 uuid;
begin
  -- Staff (sample — no sign-in yet)
  insert into public.profiles (full_name, email, phone, role, desk) values
    ('Sample Ops Manager', 'ops.manager@example.com', '+233 20 000 0001', 'Operations Manager', 'Management')
    returning id into p_ops;
  insert into public.profiles (full_name, email, phone, role, desk, line_manager_id) values
    ('Sample Import Lead', 'import.lead@example.com', '+233 20 000 0002', 'Desk Lead', 'Import', p_ops)
    returning id into p_lead;
  insert into public.profiles (full_name, email, phone, role, desk, line_manager_id) values
    ('Sample Import Officer', 'import.officer@example.com', '+233 20 000 0003', 'Officer', 'Import', p_lead)
    returning id into p_imp;
  insert into public.profiles (full_name, email, phone, role, desk, line_manager_id) values
    ('Sample Export Officer', 'export.officer@example.com', '+233 20 000 0004', 'Officer', 'Export & Transport', p_ops)
    returning id into p_exp;
  insert into public.profiles (full_name, email, phone, role, desk, line_manager_id) values
    ('Sample Finance Officer', 'finance@example.com', '+233 20 000 0005', 'Finance', 'Finance', p_ops)
    returning id into p_fin;

  -- Customers (fictional)
  insert into public.customers (name, tin, contact_person, phone, email, address, credit_terms_days, risk_rating)
    values ('Sample Agro Feeds Ltd', 'C0000000001', 'A. Mensah', '+233 30 000 1000', 'ops@agro.example.com', 'Tema Heavy Industrial Area', 30, 'Low')
    returning id into c_agro;
  insert into public.customers (name, tin, contact_person, phone, credit_terms_days, risk_rating)
    values ('Sample Pharma Distributors', 'C0000000002', 'B. Owusu', '+233 30 000 2000', 14, 'Medium')
    returning id into c_pharma;
  insert into public.customers (name, tin, contact_person, credit_terms_days, risk_rating, prepayment_required, notes)
    values ('Sample Cocoa Exporters', 'C0000000003', 'K. Asante', 0, 'High', true, 'Prepayment before any port charges.')
    returning id into c_cocoa;

  -- 1. Import by sea, 3 × 40HC, at the port, free time running out
  insert into public.shipments (customer_id, service_type, mode, bl_or_awb_no, shipping_line_or_airline,
      vessel_or_flight, voyage, port_of_loading, port_of_discharge, eta, ata, cargo_description, hs_codes,
      packages, weight_kg, declaration_no, assigned_officer_id, desk_lead_id, status,
      next_action, next_action_owner_id, next_action_due, quoted_amount, estimated_cost)
    values (c_agro, 'Import', 'Sea', 'MEDU0000001', 'MSC', 'MSC SAMPLE', 'NX601A', 'Rotterdam', 'Tema',
      current_date - 6, current_date - 5, 'Animal feed premix', '{2309.90}', 1800, 75000,
      '40120260000001', p_imp, p_lead, 'Clearance in Progress',
      'Pay shipping line and collect DO', p_imp, now() + interval '6 hours', 42000, 30500)
    returning id into s1;
  insert into public.containers (shipment_id, container_no, size_type, seal_no, discharge_date, free_days)
    values (s1, 'MSKU1000001', '40HC', 'SL1001', current_date - 5, 7) returning id into k1;
  insert into public.containers (shipment_id, container_no, size_type, seal_no, discharge_date, free_days)
    values (s1, 'MSKU1000002', '40HC', 'SL1002', current_date - 5, 7) returning id into k2;
  insert into public.containers (shipment_id, container_no, size_type, seal_no, discharge_date, free_days)
    values (s1, 'MSKU1000003', '40HC', 'SL1003', current_date - 5, 7);
  insert into public.documents (shipment_id, doc_type, is_original, received_at, status, uploaded_by)
    values (s1, 'Bill of Lading', true, now() - interval '8 days', 'Verified', p_imp) returning id into d_bl;
  insert into public.documents (shipment_id, doc_type, received_at, status, uploaded_by)
    values (s1, 'Assessment', now() - interval '2 days', 'Received', p_imp) returning id into d_assess;
  insert into public.documents (shipment_id, doc_type, status) values (s1, 'Delivery Order', 'Missing');
  insert into public.payment_requests (shipment_id, payee, payee_type, amount, currency, supporting_doc_id,
      deadline, consequence_if_late, priority, requested_by, status)
    values (s1, 'MSC Ghana', 'Shipping Line', 9800, 'GHS', d_bl, now() + interval '20 hours',
      'No delivery order; demurrage starts in 2 days', 'Critical', p_imp, 'Submitted')
    returning id into pr1;
  insert into public.payment_requests (shipment_id, payee, payee_type, amount, deadline, priority, requested_by, status)
    values (s1, 'MPS Terminal', 'Terminal', 6400, now() + interval '3 days', 'High', p_imp, 'Draft');
  insert into public.cost_lines (shipment_id, category, estimated_amount, actual_amount) values
    (s1, 'Duty', 18000, 18650), (s1, 'Shipping line', 9500, null), (s1, 'Terminal', 3000, null);
  update public.cost_lines set payment_request_id = pr1 where shipment_id = s1 and category = 'Shipping line';
  insert into public.document_custody (document_id, taken_by, purpose)
    values (d_bl, p_imp, 'Original BL to MSC for delivery order');

  -- 2. Import by air, pharmaceuticals, documentation stage, waiting on a permit
  insert into public.shipments (customer_id, service_type, mode, bl_or_awb_no, shipping_line_or_airline,
      vessel_or_flight, port_of_loading, port_of_discharge, eta, cargo_description, hs_codes, packages,
      weight_kg, assigned_officer_id, desk_lead_id, status, next_action, next_action_owner_id,
      next_action_due, delay_reason, quoted_amount, estimated_cost)
    values (c_pharma, 'Import', 'Air', '176-00000001', 'Emirates SkyCargo', 'EK787', 'Mumbai', 'Kotoka (ACC)',
      current_date + 2, 'Paracetamol tablets', '{3004.90}', 40, 620, p_imp, p_lead, 'Documentation in Progress',
      'Follow up FDA permit', p_imp, now() - interval '4 hours', 'FDA permit not yet issued', 15500, 9200)
    returning id into s2;
  insert into public.documents (shipment_id, doc_type, status) values (s2, 'Permit', 'Missing');
  insert into public.documents (shipment_id, doc_type, received_at, status) values (s2, 'AWB', now() - interval '1 day', 'Received');
  insert into public.exceptions (shipment_id, type, description, raised_by, escalation_level, owner_id, due, root_cause)
    values (s2, 'Delay', 'FDA permit pending 6 days; cargo lands in 2 days.', p_imp, 2, p_lead, now() + interval '1 day', 'Documentation')
    returning id into ex1;
  insert into public.actions (source, exception_id, description, owner_id, due)
    values ('Exception', ex1, 'Call FDA desk officer and escalate permit', p_lead, current_date + 1);

  -- 3. Export by sea, cocoa, declared, 1 × 20GP
  insert into public.shipments (customer_id, service_type, mode, bl_or_awb_no, shipping_line_or_airline,
      vessel_or_flight, voyage, port_of_loading, port_of_discharge, eta, cargo_description, hs_codes,
      packages, weight_kg, declaration_no, assigned_officer_id, status, next_action, next_action_owner_id,
      next_action_due, quoted_amount, estimated_cost)
    values (c_cocoa, 'Export', 'Sea', 'MAEU0000003', 'Maersk', 'MAERSK SAMPLE', '612W', 'Tema', 'Antwerp',
      current_date + 9, 'Cocoa butter', '{1804.00}', 400, 20000, '40120260000003', p_exp, 'Documentation in Progress',
      'Gate in before cut-off', p_exp, now() + interval '2 days', 12000, 8000)
    returning id into s3;
  insert into public.containers (shipment_id, container_no, size_type, seal_no)
    values (s3, 'MRKU3000001', '20GP', 'ML3001') returning id into k3;
  insert into public.payment_requests (shipment_id, payee, payee_type, amount, deadline, priority, requested_by, status)
    values (s3, 'GPHA', 'GPHA', 2100, now() + interval '30 hours', 'High', p_exp, 'Submitted')
    returning id into pr2;
  update public.payment_requests set status = 'Approved' where id = pr2;   -- approved_by stays empty (system)
  insert into public.cash_advances (shipment_id, officer_id, amount, purpose, approved_by, status)
    values (s3, p_exp, 1500, 'Port inspection and loading', p_ops, 'Issued')
    returning id into ca1;
  update public.cash_advances set issued_at = now() - interval '52 hours' where id = ca1;  -- now overdue

  -- 4. Transport only, delivered, waiting for invoice
  insert into public.shipments (customer_id, service_type, mode, cargo_description, packages, weight_kg,
      assigned_officer_id, status, next_action, next_action_owner_id, next_action_due, quoted_amount,
      estimated_cost, actual_cost)
    values (c_agro, 'Transport', 'Road', 'Bagged feed, Tema to Kumasi', 600, 30000, p_exp, 'Delivered',
      'Raise invoice', p_fin, now() + interval '1 day', 9000, 6500, 6200)
    returning id into s4;
  insert into public.transport_jobs (shipment_id, transporter, truck_no, driver_name, driver_phone, rate,
      pickup_at, delivered_at, delivery_address, status)
    values (s4, 'Sample Haulage Co', 'GT 1234-26', 'Kofi Driver', '+233 24 000 0000', 6200,
      now() - interval '2 days', now() - interval '1 day', 'Sample Agro Feeds, Kumasi', 'Delivered');
  insert into public.documents (shipment_id, doc_type, received_at, status) values (s4, 'POD', now() - interval '1 day', 'Received');
  insert into public.cost_lines (shipment_id, category, estimated_amount, actual_amount, variance_note)
    values (s4, 'Transport', 6500, 6200, 'Negotiated lower rate');

  -- 5. Warehouse, goods received, invoiced
  insert into public.shipments (customer_id, service_type, cargo_description, packages, assigned_officer_id,
      status, quoted_amount, estimated_cost, actual_cost, invoiced_amount)
    values (c_pharma, 'Warehouse', 'Storage of medical consumables', 120, p_lead, 'Invoiced', 4800, 1500, 1350, 4800)
    returning id into s5;
  insert into public.warehouse_movements (shipment_id, customer_id, movement_type, item, quantity, unit,
      location, condition_notes, handled_by)
    values (s5, c_pharma, 'Receipt', 'Cartons – medical gloves', 120, 'cartons', 'Bay B-04', 'Good, 2 cartons dented', p_lead);
  insert into public.invoices (shipment_id, invoice_no, invoice_date, amount, due_date, amount_paid, status)
    values (s5, 'INV-2026-0001', current_date - 20, 4800, current_date - 6, 2000, 'Issued');

  -- Working dates, shippers and one price list, so the reports have something to show
  update public.shipments set shipper = 'Sample Feeds BV', pre_alert_on = current_date - 20, opened_on = current_date - 20,
         permit_agencies = 'GSA, IDF', permits_applied_on = current_date - 18, permits_approved_on = current_date - 13,
         boe_submitted_on = current_date - 9, boe_assessed_on = current_date - 5, duty_paid_on = current_date - 2 where id = s1;
  update public.shipments set shipper = 'Sample Pharma GmbH', pre_alert_on = current_date - 8, opened_on = current_date - 7,
         permit_agencies = 'FDA, IDF', permits_applied_on = current_date - 6 where id = s2;
  update public.shipments set pre_alert_on = current_date - 5, opened_on = current_date - 5, boe_submitted_on = current_date - 1 where id = s3;
  update public.shipments set opened_on = current_date - 4 where id = s4;
  update public.shipments set opened_on = current_date - 40 where id = s5;
  update public.customers set free_days = 10,
         rate_card = '{"revenue":{"per20":900,"per40":1200},"expense":{"per20":70,"per40":70}}' where id = c_agro;
end $$;

-- Mark overdue cash advances and invoices (normally a daily job).
select public.refresh_overdue();

commit;

select file_ref, customer_name, status, next_action from public.shipment_facts order by file_ref;
