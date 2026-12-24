-- CONNEX ERP · 7 · Approval limits enforced in the database, document storage and API permissions
-- Supabase lets a signed-in user call the database directly, so these checks live here,
-- not only in the app.

-- Exchange rates used to compare approvals with limits (limits are in GHS). PLACEHOLDER rates.
insert into public.settings (key, value, description) values
('fx_to_ghs', '{"GHS":1,"USD":15.5,"EUR":16.8,"GBP":19.6}',
 'GHS per unit of each currency, used to check approval limits. Update when rates move.')
on conflict (key) do nothing;

-- The signed-in user's role (null for the service role / system).
create function public.current_role_name()
returns public.user_role language plpgsql stable security definer set search_path = '' as $$
declare r public.user_role;
begin
  select p.role into r from public.profiles p
   where p.user_id = auth.uid() and p.active and not p.archived;
  return r;
end $$;

-- Raises unless the signed-in user's limit for this decision covers the amount.
create function private.assert_within_limit(p_setting text, p_amount numeric, p_currency text)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_role public.user_role := public.current_role_name();
  v_limits jsonb := public.setting(p_setting) -> 'limits';
  v_rate numeric := (public.setting('fx_to_ghs') ->> p_currency)::numeric;
  v_ghs numeric;
begin
  if auth.uid() is null then return; end if;                       -- system / service role
  if v_role is null then raise exception 'Your account is not active'; end if;
  if v_rate is null or v_rate <= 0 then
    raise exception 'No exchange rate for % in settings (fx_to_ghs)', p_currency;
  end if;
  v_ghs := p_amount * v_rate;
  if v_limits ? v_role::text and v_limits -> v_role::text = 'null'::jsonb then return; end if;  -- no limit
  if v_ghs > coalesce((v_limits ->> v_role::text)::numeric, 0) then
    raise exception 'Above your approval limit: % can approve up to GHS % (this is GHS %)',
      v_role, coalesce((v_limits ->> v_role::text)::numeric, 0), round(v_ghs, 2);
  end if;
end $$;

create function private.payment_request_controls()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.current_profile_id();
  v_role public.user_role := public.current_role_name();
  v_old public.payment_status := case when tg_op = 'UPDATE' then old.status end;
begin
  if auth.uid() is null then return new; end if;                    -- system / service role

  if tg_op = 'INSERT' then
    if new.status not in ('Draft', 'Submitted') then
      raise exception 'A new request starts as Draft or Submitted';
    end if;
    new.requested_by := me;
    new.approved_by := null; new.approved_at := null; new.paid_by := null; new.paid_at := null;
    return new;
  end if;

  -- Who asked, approved and paid is recorded by the database, never typed in.
  new.requested_by := old.requested_by;
  new.approved_by := old.approved_by; new.approved_at := old.approved_at;
  new.paid_by := old.paid_by;         new.paid_at := old.paid_at;

  -- What is being paid is frozen once submitted.
  if old.status <> 'Draft' and
     (new.amount, new.currency, new.payee, new.payee_type, new.shipment_id)
     is distinct from (old.amount, old.currency, old.payee, old.payee_type, old.shipment_id) then
    raise exception 'Payee and amount cannot change after a request is submitted. Reject it and raise a new one';
  end if;

  if new.status is not distinct from v_old then return new; end if;

  if new.status = 'Submitted' and v_old = 'Draft' then
    new.requested_at := now();
  elsif new.status = 'Approved' and v_old = 'Submitted' then
    if old.requested_by = me then raise exception 'You cannot approve your own payment request'; end if;
    perform private.assert_within_limit('authority.payment_request', new.amount, new.currency);
    new.approved_by := me; new.approved_at := now();
  elsif new.status = 'Rejected' and v_old = 'Submitted' then
    if v_role not in ('Desk Lead', 'Finance', 'Operations Manager', 'Managing Director', 'Admin') then
      raise exception 'Only a desk lead, finance or a manager can reject a request';
    end if;
  elsif new.status = 'Paid' and v_old = 'Approved' then
    if v_role not in ('Finance', 'Operations Manager', 'Managing Director', 'Admin') then
      raise exception 'Only finance or a manager can record a payment';
    end if;
    new.paid_by := me; new.paid_at := now();
  elsif new.status = 'Receipted' and v_old = 'Paid' then
    null;
  else
    raise exception 'A request cannot go from % to %', v_old, new.status;
  end if;
  return new;
end $$;
create trigger d_payment_request_controls before insert or update on public.payment_requests
  for each row execute function private.payment_request_controls();

create function private.cash_advance_controls()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.current_profile_id();
  v_role public.user_role := public.current_role_name();
  v_money boolean := v_role in ('Finance', 'Operations Manager', 'Managing Director', 'Admin');
begin
  if auth.uid() is null then return new; end if;

  if tg_op = 'INSERT' then
    if new.status <> 'Requested' then raise exception 'A new cash advance starts as Requested'; end if;
    new.approved_by := null; new.issued_by := null; new.issued_at := null; new.retired_at := null;
    return new;
  end if;

  if old.approved_by is not null and
     (new.amount, new.officer_id, new.shipment_id) is distinct from (old.amount, old.officer_id, old.shipment_id) then
    raise exception 'Amount and officer cannot change after approval';
  end if;

  if old.approved_by is not null then
    new.approved_by := old.approved_by;
  elsif new.approved_by is not null then
    if me in (new.officer_id, old.officer_id) then raise exception 'You cannot approve your own cash advance'; end if;
    perform private.assert_within_limit('authority.cash_advance', new.amount, 'GHS');
    new.approved_by := me;
  end if;

  if old.issued_at is not null then
    new.issued_at := old.issued_at; new.issued_by := old.issued_by;
    new.retire_due := old.retire_due;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'Issued' and old.status = 'Requested' then
      if new.approved_by is null then raise exception 'Approve the cash advance before issuing it'; end if;
      if not v_money then raise exception 'Only finance or a manager can issue cash'; end if;
      new.issued_at := now(); new.issued_by := me;
    elsif new.status = 'Retired' and old.status in ('Issued', 'Overdue') then
      if me <> old.officer_id and not v_money then
        raise exception 'Only the officer, finance or a manager can retire this advance';
      end if;
      if new.amount_spent is null then raise exception 'Enter the amount spent'; end if;
      new.retired_at := now();
    else
      raise exception 'A cash advance cannot go from % to %', old.status, new.status;
    end if;
  end if;
  return new;
end $$;
create trigger d_cash_advance_controls before insert or update on public.cash_advances
  for each row execute function private.cash_advance_controls();

-- Viewers read only: every write policy now also needs a role that can write.
create function public.can_write()
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce(public.current_role_name() <> 'Viewer', false);
end $$;
do $$
declare t text;
begin
  foreach t in array array[
    'customers', 'shipments', 'containers', 'documents', 'milestones', 'document_custody',
    'handovers', 'payment_requests', 'cash_advances', 'cash_advance_receipts', 'transport_jobs',
    'warehouse_movements', 'cost_lines', 'invoices', 'exceptions', 'actions']
  loop
    execute format('alter policy "Active staff add" on public.%I with check ((select public.can_write()))', t);
    execute format('alter policy "Active staff edit" on public.%I using ((select public.can_write())) with check ((select public.can_write()))', t);
  end loop;
end $$;

-- Archiving a shipment, customer or invoice is a manager decision.
create function private.archive_needs_manager()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.archived and not old.archived and not public.is_manager() then
    raise exception 'Only a manager can archive a %', regexp_replace(tg_table_name, 's$', '');
  end if;
  return new;
end $$;
create trigger d_archive_needs_manager before update on public.shipments
  for each row execute function private.archive_needs_manager();
create trigger d_archive_needs_manager before update on public.customers
  for each row execute function private.archive_needs_manager();
create trigger d_archive_needs_manager before update on public.invoices
  for each row execute function private.archive_needs_manager();

-- A password reset happens in Supabase Auth, which the change log does not see. The app calls this first.
create function public.log_password_reset(p_profile_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'Only a manager can reset a password'; end if;
  insert into public.audit_log (table_name, record_id, action, new_values, user_id, auth_uid)
  values ('profiles', p_profile_id, 'update', '{"password": "reset by a manager"}',
          public.current_profile_id(), auth.uid());
end $$;

-- ── Storage: private bucket for shipment documents ───────────────────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 20971520)      -- 20 MB per file
on conflict (id) do nothing;

create policy "Active staff read documents" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and (select public.is_active_user()));
create policy "Active staff upload documents" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (select public.can_write()));
-- No update or delete policy: uploaded files are kept as evidence.

-- ── Who can reach what through the Supabase API ──────────────────────────
-- Older Supabase projects give the API every right on a new table; newer ones give none.
-- Set the rights here so both behave the same: signed-in staff read, add and edit, nobody
-- deletes, visitors get nothing. Row-level security still decides which rows.
do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'customers', 'shipments', 'containers', 'milestones', 'documents', 'document_custody',
    'handovers', 'payment_requests', 'cash_advances', 'cash_advance_receipts', 'transport_jobs',
    'warehouse_movements', 'cost_lines', 'invoices', 'exceptions', 'actions', 'settings',
    'audit_log', 'container_status', 'open_shipments_overview']
  loop
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated, service_role', t);
    if t not in ('audit_log', 'container_status', 'open_shipments_overview') then
      execute format('grant insert, update on public.%I to authenticated, service_role', t);
    end if;
  end loop;
end $$;

-- setting() ran with full rights, so anyone could read the approval limits through it.
-- Now it reads as the caller, and row-level security on settings applies.
alter function public.setting(text, jsonb) security invoker;

revoke execute on function
  public.status_stage(public.shipment_status), public.current_profile_id(), public.is_active_user(),
  public.is_manager(), public.setting(text, jsonb), public.current_role_name(), public.can_write(),
  public.advance_shipment(uuid, public.shipment_status, text, uuid), public.log_password_reset(uuid),
  public.refresh_overdue()
  from public, anon, authenticated;
grant execute on function
  public.status_stage(public.shipment_status), public.current_profile_id(), public.is_active_user(),
  public.is_manager(), public.setting(text, jsonb), public.current_role_name(), public.can_write(),
  public.advance_shipment(uuid, public.shipment_status, text, uuid), public.log_password_reset(uuid)
  to authenticated, service_role;
grant execute on function public.refresh_overdue() to service_role;
