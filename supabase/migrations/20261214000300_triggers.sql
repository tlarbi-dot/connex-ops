-- CONNEX ERP · 3/6 · Triggers: row metadata, audit log, file numbers, workflow stamps

-- ── Row metadata + audit on every table (audit_log excluded) ─────────────
do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'customers', 'shipments', 'containers', 'documents', 'milestones',
    'document_custody', 'handovers', 'payment_requests', 'cash_advances', 'cash_advance_receipts',
    'transport_jobs', 'warehouse_movements', 'cost_lines', 'invoices', 'exceptions', 'actions',
    'settings']
  loop
    execute format('create trigger a_set_row_meta before insert or update on public.%I
                    for each row execute function private.set_row_meta()', t);
    execute format('create trigger z_write_audit after insert or update or delete on public.%I
                    for each row execute function private.write_audit()', t);
  end loop;
end $$;

-- ── audit_log cannot be changed or deleted ────────────────────────────────
create function private.block_audit_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_log is append-only';
end $$;
create trigger block_audit_update before update or delete on public.audit_log
  for each row execute function private.block_audit_change();
create trigger block_audit_truncate before truncate on public.audit_log
  for each statement execute function private.block_audit_change();

-- ── File numbers: CNX-IMP-2026-0001 ───────────────────────────────────────
create table private.file_ref_counters (
  prefix  text not null,
  year    integer not null,
  last_no integer not null,
  primary key (prefix, year)
);

create function private.assign_file_ref()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_prefix text := case new.service_type
    when 'Import' then 'IMP' when 'Export' then 'EXP'
    when 'Transport' then 'TRN' when 'Warehouse' then 'WHS' end;
  v_year int := extract(year from now() at time zone 'Africa/Accra')::int;
  v_no int;
begin
  if new.file_ref is not null and public.current_profile_id() is null then
    return new;                          -- imports may keep an existing reference
  end if;
  insert into private.file_ref_counters as c (prefix, year, last_no)
  values (v_prefix, v_year, 1)
  on conflict (prefix, year) do update set last_no = c.last_no + 1
  returning last_no into v_no;
  new.file_ref := format('CNX-%s-%s-%s', v_prefix, v_year, lpad(v_no::text, 4, '0'));
  return new;
end $$;
create trigger b_assign_file_ref before insert on public.shipments
  for each row execute function private.assign_file_ref();

-- File references and service types never change after the file is opened.
create function private.protect_shipment()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.file_ref is distinct from old.file_ref then
      raise exception 'File reference % cannot be changed', old.file_ref;
    end if;
    if new.service_type is distinct from old.service_type then
      raise exception 'Service type cannot be changed (it is part of file reference %)', old.file_ref;
    end if;
  end if;
  -- Stamp the dates the first time a file reaches these stages.
  if new.status >= 'Delivered' and new.delivered_at is null then new.delivered_at := now(); end if;
  if new.status >= 'Invoiced'  and new.invoiced_at  is null then new.invoiced_at  := now(); end if;
  if new.status =  'Closed'    and new.closed_at    is null then new.closed_at    := now(); end if;
  return new;
end $$;
create trigger c_protect_shipment before insert or update on public.shipments
  for each row execute function private.protect_shipment();

-- ── Milestones: every status change is recorded ──────────────────────────
create function private.milestone_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.current_profile_id();
begin
  if me is not null then
    new.changed_by := me;
    new.changed_at := now();
  end if;
  return new;
end $$;
create trigger b_milestone_defaults before insert on public.milestones
  for each row execute function private.milestone_defaults();

create function private.log_status_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('connex.skip_milestone', true) = 'on' then return null; end if;
  if tg_op = 'INSERT' then
    insert into public.milestones (shipment_id, status_from, status_to, changed_at)
    values (new.id, null, new.status, new.created_at);
  elsif new.status is distinct from old.status then
    insert into public.milestones (shipment_id, status_from, status_to)
    values (new.id, old.status, new.status);
  end if;
  return null;
end $$;
create trigger m_log_status_change after insert or update of status on public.shipments
  for each row execute function private.log_status_change();

-- Use this from the app to move a file with a note and evidence in one step.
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

  perform set_config('connex.skip_milestone', 'on', true);
  update public.shipments set status = p_status where id = p_shipment_id;
  perform set_config('connex.skip_milestone', 'off', true);

  insert into public.milestones (shipment_id, status_from, status_to, note, evidence_file_id)
  values (p_shipment_id, v_from, p_status, p_note, p_evidence_file_id)
  returning id into v_id;
  return v_id;
end $$;

-- ── Containers: tidy container numbers (msku 123456-7 → MSKU1234567) ─────
create function private.normalise_container()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.container_no := upper(regexp_replace(new.container_no, '[^A-Za-z0-9]', '', 'g'));
  new.size_type := upper(nullif(trim(new.size_type), ''));
  return new;
end $$;
create trigger b_normalise_container before insert or update on public.containers
  for each row execute function private.normalise_container();

-- ── Payment requests: stamp who / when at each step ──────────────────────
create function private.payment_request_flow()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.current_profile_id();
begin
  if tg_op = 'INSERT' then
    new.requested_by := coalesce(me, new.requested_by);
  end if;
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    if new.status = 'Submitted' then
      new.requested_at := coalesce(new.requested_at, now());
    elsif new.status = 'Approved' then
      new.approved_by := coalesce(me, new.approved_by);
      new.approved_at := coalesce(new.approved_at, now());
    elsif new.status = 'Paid' then
      new.paid_by := coalesce(me, new.paid_by);
      new.paid_at := coalesce(new.paid_at, now());
    end if;
  end if;
  return new;
end $$;
create trigger b_payment_request_flow before insert or update on public.payment_requests
  for each row execute function private.payment_request_flow();

-- ── Cash advances: retire within 48 h of issue (hours come from settings) ─
create function private.cash_advance_flow()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.current_profile_id();
  v_hours int := coalesce((public.setting('cash_advance_retire_hours') #>> '{}')::int, 48);
begin
  if new.status = 'Issued' and new.issued_at is null then
    new.issued_at := now();
    new.issued_by := coalesce(me, new.issued_by);
  end if;
  if new.retired_at is not null and new.status in ('Issued', 'Overdue') then
    new.status := 'Retired';
  end if;
  new.retire_due := new.issued_at + make_interval(hours => v_hours);
  return new;
end $$;
create trigger b_cash_advance_flow before insert or update on public.cash_advances
  for each row execute function private.cash_advance_flow();

-- ── Invoices: status follows the amount paid ─────────────────────────────
create function private.invoice_flow()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status <> 'Draft' then
    if new.amount > 0 and new.amount_paid >= new.amount then
      new.status := 'Paid';
      new.paid_at := coalesce(new.paid_at, now());
    elsif new.amount_paid > 0 and new.status in ('Issued', 'Paid') then
      new.status := 'Part-paid';
    end if;
  end if;
  return new;
end $$;
create trigger b_invoice_flow before insert or update on public.invoices
  for each row execute function private.invoice_flow();

-- ── Profiles: only managers change role, desk, line manager or access ────
create function private.protect_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.is_manager() then return new; end if;
  if (new.role, new.desk, new.active, new.line_manager_id, new.user_id, new.archived, new.email)
     is distinct from
     (old.role, old.desk, old.active, old.line_manager_id, old.user_id, old.archived, old.email) then
    raise exception 'Only a manager can change role, desk, line manager, email or access';
  end if;
  return new;
end $$;
create trigger b_protect_profile before update on public.profiles
  for each row execute function private.protect_profile();

-- ── New sign-ups: link to an existing profile by email, else create an inactive one
create function private.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set user_id = new.id
   where lower(email) = lower(new.email) and user_id is null and not archived;
  if not found then
    insert into public.profiles (user_id, email, full_name, active)
    values (new.id, new.email,
            coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
            false);                       -- a manager must activate the account
  end if;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_auth_user();

-- ── Overdue flags (run daily; see README for pg_cron) ────────────────────
create function public.refresh_overdue()
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.cash_advances set status = 'Overdue'
   where status = 'Issued' and retired_at is null and retire_due < now() and not archived;
  update public.invoices set status = 'Overdue'
   where status in ('Issued', 'Part-paid') and due_date < current_date and not archived;
end $$;
revoke execute on function public.refresh_overdue() from public;
