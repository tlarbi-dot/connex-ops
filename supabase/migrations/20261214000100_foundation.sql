-- CONNEX ERP · 1/6 · Foundation: schemas, types and helper functions
-- Every business table carries: id, created_at, created_by, updated_at, updated_by, archived.
-- Rows are archived, never deleted.

create schema if not exists private;
revoke all on schema private from public;
comment on schema private is 'Internal trigger functions and counters. Not exposed through the Supabase API.';

-- ── Types ─────────────────────────────────────────────────────────────────
create type public.user_role as enum (
  'Admin', 'Managing Director', 'Operations Manager', 'Desk Lead', 'Officer', 'Finance', 'Viewer');
create type public.desk as enum (
  'Import', 'Export & Transport', 'Warehouse', 'Support', 'Management', 'Finance');
create type public.risk_rating as enum ('Low', 'Medium', 'High');
create type public.service_type as enum ('Import', 'Export', 'Transport', 'Warehouse');
create type public.transport_mode as enum ('Sea', 'Air', 'Road');
-- The 9 stages of a file. Order matters: stage number = position.
create type public.shipment_status as enum (
  'Opened',               -- 1
  'Documentation',        -- 2
  'Permits & exemptions', -- 3
  'Declared',             -- 4  ICUMS declaration lodged
  'Duty paid',            -- 5
  'Released',             -- 6
  'Delivered',            -- 7
  'Invoiced',             -- 8
  'Closed');              -- 9
create type public.document_type as enum (
  'Bill of Lading', 'AWB', 'Commercial Invoice', 'Packing List', 'Permit', 'Exemption',
  'Declaration', 'Assessment', 'Release', 'Delivery Order', 'Waybill', 'POD', 'Receipt', 'Other');
create type public.document_status as enum ('Missing', 'Received', 'Verified', 'Rejected');
create type public.payee_type as enum (
  'Customs', 'GPHA', 'Terminal', 'Shipping Line', 'Transporter', 'Other');
create type public.priority as enum ('Critical', 'High', 'Routine');
create type public.payment_status as enum (
  'Draft', 'Submitted', 'Approved', 'Rejected', 'Paid', 'Receipted');
create type public.cash_advance_status as enum ('Requested', 'Issued', 'Retired', 'Overdue');
create type public.transport_status as enum (
  'Planned', 'Dispatched', 'In transit', 'Delivered', 'Cancelled');
create type public.movement_type as enum ('Receipt', 'Dispatch', 'Adjustment');
create type public.cost_category as enum (
  'Duty', 'Port charges', 'Terminal', 'Shipping line', 'Transport', 'Warehouse', 'Demurrage', 'Other');
create type public.invoice_status as enum ('Draft', 'Issued', 'Part-paid', 'Paid', 'Overdue');
create type public.exception_type as enum (
  'Delay', 'Demurrage risk', 'Cargo discrepancy', 'Customer complaint', 'Payment delay',
  'Integrity concern', 'Safety', 'Other');
create type public.root_cause as enum (
  'Customer', 'Documentation', 'Payment', 'Customs', 'Shipping line', 'Terminal', 'Transport',
  'Internal', 'Other');
create type public.action_source as enum ('Huddle', 'Weekly review', 'Management review', 'Exception');
create type public.action_status as enum ('Open', 'In progress', 'Done', 'Cancelled');
create type public.audit_action as enum ('insert', 'update', 'archive', 'restore', 'delete');

-- ── Helper functions ──────────────────────────────────────────────────────
-- Stage number (1-9) of a status.
create function public.status_stage(s public.shipment_status)
returns smallint language sql immutable parallel safe set search_path = '' as $$
  select case s
    when 'Opened' then 1 when 'Documentation' then 2 when 'Permits & exemptions' then 3
    when 'Declared' then 4 when 'Duty paid' then 5 when 'Released' then 6
    when 'Delivered' then 7 when 'Invoiced' then 8 when 'Closed' then 9 end::smallint
$$;

-- The signed-in user's profile id (null for the service role, migrations and imports).
create function public.current_profile_id()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare pid uuid;
begin
  if auth.uid() is null then return null; end if;
  select p.id into pid from public.profiles p
   where p.user_id = auth.uid() and not p.archived limit 1;
  return pid;
end $$;

-- True when the signed-in user has an active, non-archived profile.
create function public.is_active_user()
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (select 1 from public.profiles p
                  where p.user_id = auth.uid() and p.active and not p.archived);
end $$;

-- True for Admin, Managing Director and Operations Manager.
create function public.is_manager()
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (select 1 from public.profiles p
                  where p.user_id = auth.uid() and p.active and not p.archived
                    and p.role in ('Admin', 'Managing Director', 'Operations Manager'));
end $$;

-- A setting's value, or a fallback when it is not set.
create function public.setting(p_key text, p_default jsonb default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  select s.value into v from public.settings s where s.key = p_key and not s.archived;
  return coalesce(v, p_default);
end $$;

-- ── Trigger functions shared by every table ──────────────────────────────
-- Fills created_*/updated_* on the server so nobody can fake who or when.
-- A signed-in user always gets server time and their own profile id. The service
-- role (imports, seed data) may supply historical values.
create function private.set_row_meta()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.current_profile_id();
begin
  if tg_op = 'INSERT' then
    if me is not null then
      new.created_at := now();
      new.created_by := me;
    else
      new.created_at := coalesce(new.created_at, now());
    end if;
    new.updated_at := new.created_at;
    new.updated_by := new.created_by;
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.updated_at := now();
    if me is not null then
      new.updated_by := me;
    elsif new.updated_by is not distinct from old.updated_by then
      new.updated_by := null;            -- changed by the system
    end if;
  end if;
  return new;
end $$;

-- Writes every insert, update, archive and delete to audit_log.
-- Updates store only the columns that changed (before and after).
create function private.write_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb; v_new jsonb; v_action public.audit_action; v_id uuid;
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new); v_action := 'insert'; v_id := new.id;
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old); v_action := 'delete'; v_id := old.id;
  else
    select jsonb_object_agg(n.key, o.value), jsonb_object_agg(n.key, n.value)
      into v_old, v_new
      from jsonb_each(to_jsonb(new)) n
      join jsonb_each(to_jsonb(old)) o using (key)
     where n.value is distinct from o.value
       and n.key not in ('updated_at', 'updated_by');
    if v_new is null then return null; end if;          -- nothing really changed
    v_action := case
      when not old.archived and new.archived then 'archive'
      when old.archived and not new.archived then 'restore'
      else 'update' end;
    v_id := new.id;
  end if;

  insert into public.audit_log (table_name, record_id, action, old_values, new_values, user_id, auth_uid)
  values (tg_table_name, v_id, v_action, v_old, v_new, public.current_profile_id(), auth.uid());
  return null;
end $$;
