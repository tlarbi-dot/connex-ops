-- CONNEX ERP: the complete database for a NEW Supabase project. No sample data.
-- Supabase > SQL Editor > New query > paste > Run. All or nothing: if anything fails, nothing is changed.
begin;

-- ===== 20261214000100_foundation.sql =====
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

-- ===== 20261214000200_tables.sql =====
-- CONNEX ERP · 2/6 · Tables, foreign keys, computed columns and indexes
-- Money is numeric(14,2). Times are timestamptz (Ghana is UTC+0). Calendar days are date.

-- ── 1. profiles ───────────────────────────────────────────────────────────
create table public.profiles (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  user_id     uuid unique references auth.users(id) on delete set null,
  full_name   text not null,
  phone       text,
  email       text,
  role        public.user_role not null default 'Viewer',
  desk        public.desk,
  line_manager_id uuid references public.profiles(id) on delete set null,
  active      boolean not null default true,
  constraint profiles_not_own_manager check (line_manager_id is null or line_manager_id <> id)
);
create unique index profiles_email_key on public.profiles (lower(email)) where email is not null and not archived;
comment on table public.profiles is 'Staff. user_id links to Supabase Auth; a profile can exist before the person first signs in.';

-- ── 2. customers ──────────────────────────────────────────────────────────
create table public.customers (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  name        text not null,
  tin         text,
  contact_person text,
  phone       text,
  email       text,
  address     text,
  credit_terms_days integer not null default 0 check (credit_terms_days >= 0),
  risk_rating public.risk_rating not null default 'Low',
  prepayment_required boolean not null default false,
  notes       text
);
create unique index customers_tin_key on public.customers (upper(tin)) where tin is not null and not archived;
create index customers_name_idx on public.customers (lower(name));

-- ── 3. shipments ──────────────────────────────────────────────────────────
create table public.shipments (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  file_ref    text not null unique,            -- set by trigger: CNX-IMP-2026-0001
  customer_id uuid not null references public.customers(id) on delete restrict,
  service_type public.service_type not null,
  mode        public.transport_mode,
  bl_or_awb_no text,
  shipping_line_or_airline text,
  vessel_or_flight text,
  voyage      text,
  port_of_loading text,
  port_of_discharge text,
  eta         date,
  ata         date,
  cargo_description text,
  hs_codes    text[] not null default '{}',
  packages    integer check (packages >= 0),
  weight_kg   numeric(12,2) check (weight_kg >= 0),
  declaration_no text,                         -- ICUMS
  assigned_officer_id uuid references public.profiles(id) on delete set null,
  desk_lead_id uuid references public.profiles(id) on delete set null,
  status      public.shipment_status not null default 'Opened',
  next_action text,
  next_action_owner_id uuid references public.profiles(id) on delete set null,
  next_action_due timestamptz,
  delay_reason text,
  currency    char(3) not null default 'GHS',
  quoted_amount   numeric(14,2),
  estimated_cost  numeric(14,2),
  actual_cost     numeric(14,2),
  invoiced_amount numeric(14,2),
  -- Margin uses actuals when they exist, otherwise the quote / estimate.
  margin numeric(14,2) generated always as (
    coalesce(invoiced_amount, quoted_amount) - coalesce(actual_cost, estimated_cost)) stored,
  delivered_at timestamptz,
  invoiced_at  timestamptz,
  closed_at    timestamptz
);
create index shipments_status_idx on public.shipments (status) where not archived;
create index shipments_assigned_officer_idx on public.shipments (assigned_officer_id);
create index shipments_bl_idx on public.shipments (upper(bl_or_awb_no));
create index shipments_declaration_idx on public.shipments (upper(declaration_no));
create index shipments_next_action_due_idx on public.shipments (next_action_due) where not archived;
create index shipments_eta_idx on public.shipments (eta) where not archived;

-- ── 4. containers ─────────────────────────────────────────────────────────
create table public.containers (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  container_no text not null,
  size_type   text,                            -- 20GP, 40HC, 40RF …
  seal_no     text,
  discharge_date date,
  free_days   integer check (free_days >= 0),
  free_time_end date generated always as (discharge_date + free_days) stored,
  released_at  timestamptz,
  gated_out_at timestamptz,
  empty_return_due  date,
  empty_returned_at timestamptz,
  -- Final day counts, filled once the container is out / back.
  -- While it is still running, read the live count from the container_status view.
  demurrage_days integer generated always as (
    greatest(0, (gated_out_at at time zone 'UTC')::date - (discharge_date + free_days))) stored,
  detention_days integer generated always as (
    greatest(0, (empty_returned_at at time zone 'UTC')::date - empty_return_due)) stored,
  demurrage_cost numeric(14,2),
  detention_cost numeric(14,2),
  constraint containers_no_format check (container_no ~ '^[A-Z]{4}[0-9]{7}$')
);
create unique index containers_shipment_no_key on public.containers (shipment_id, container_no) where not archived;
create index containers_free_time_end_idx on public.containers (free_time_end) where not archived and gated_out_at is null;
create index containers_no_idx on public.containers (container_no);

-- ── 6. documents (before milestones, which point to evidence files) ──────
create table public.documents (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid references public.shipments(id) on delete restrict,
  doc_type    public.document_type not null,
  is_original boolean not null default false,
  received_at timestamptz,
  file_path   text,                            -- path in Supabase Storage bucket "documents"
  uploaded_by uuid references public.profiles(id) on delete set null,
  status      public.document_status not null default 'Missing',
  rejection_reason text,
  constraint documents_rejection_needs_reason check (status <> 'Rejected' or rejection_reason is not null)
);
create index documents_status_idx on public.documents (status) where not archived;

-- ── 5. milestones ─────────────────────────────────────────────────────────
create table public.milestones (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  stage       smallint generated always as (public.status_stage(status_to)) stored,
  status_from public.shipment_status,
  status_to   public.shipment_status not null,
  changed_by  uuid references public.profiles(id) on delete set null,
  changed_at  timestamptz not null default now(),
  note        text,
  evidence_file_id uuid references public.documents(id) on delete set null
);
create index milestones_shipment_idx on public.milestones (shipment_id, changed_at);

-- ── 7. document_custody ───────────────────────────────────────────────────
create table public.document_custody (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  document_id uuid not null references public.documents(id) on delete restrict,
  taken_by    uuid not null references public.profiles(id) on delete restrict,
  taken_at    timestamptz not null default now(),
  purpose     text not null,
  returned_at timestamptz,
  constraint document_custody_return_after_take check (returned_at is null or returned_at >= taken_at)
);
-- Only one person can hold a document at a time.
create unique index document_custody_one_holder on public.document_custody (document_id)
  where returned_at is null and not archived;

-- ── 8. handovers ──────────────────────────────────────────────────────────
create table public.handovers (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  from_user   uuid not null references public.profiles(id) on delete restrict,
  to_user     uuid not null references public.profiles(id) on delete restrict,
  handed_at   timestamptz not null default now(),
  received_confirmed_at timestamptz,
  checklist   jsonb not null default '[]'::jsonb,   -- [{"item":"Original BL","ok":true}, …]
  missing_items text,
  correction_owner_id uuid references public.profiles(id) on delete set null,
  resubmission_due timestamptz,
  constraint handovers_different_people check (from_user <> to_user)
);

-- ── 9. payment_requests ───────────────────────────────────────────────────
create table public.payment_requests (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  payee       text not null,
  payee_type  public.payee_type not null,
  amount      numeric(14,2) not null check (amount > 0),
  currency    char(3) not null default 'GHS',
  supporting_doc_id uuid references public.documents(id) on delete set null,
  deadline    timestamptz,
  consequence_if_late text,
  priority    public.priority not null default 'Routine',
  requested_by uuid references public.profiles(id) on delete set null,
  requested_at timestamptz,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  rejected_reason text,
  paid_by     uuid references public.profiles(id) on delete set null,
  paid_at     timestamptz,
  payment_method text,
  receipt_doc_id uuid references public.documents(id) on delete set null,
  status      public.payment_status not null default 'Draft',
  -- Separation of duties: nobody approves their own request.
  constraint payment_requests_no_self_approval check (approved_by is null or approved_by <> requested_by),
  constraint payment_requests_rejection_needs_reason check (status <> 'Rejected' or rejected_reason is not null),
  constraint payment_requests_receipt_needed check (status <> 'Receipted' or receipt_doc_id is not null)
);
create index payment_requests_status_idx on public.payment_requests (status) where not archived;
create index payment_requests_deadline_idx on public.payment_requests (deadline)
  where not archived and status in ('Draft', 'Submitted', 'Approved');

-- ── 10. cash_advances ─────────────────────────────────────────────────────
create table public.cash_advances (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  officer_id  uuid not null references public.profiles(id) on delete restrict,
  amount      numeric(14,2) not null check (amount > 0),
  purpose     text not null,
  approved_by uuid references public.profiles(id) on delete set null,
  issued_by   uuid references public.profiles(id) on delete set null,
  issued_at   timestamptz,
  retire_due  timestamptz,                     -- set by trigger: issued_at + 48 h (setting)
  retired_at  timestamptz,
  amount_spent numeric(14,2) check (amount_spent >= 0),
  balance_returned numeric(14,2) check (balance_returned >= 0),
  status      public.cash_advance_status not null default 'Requested',
  constraint cash_advances_no_self_approval check (approved_by is null or approved_by <> officer_id)
);
create index cash_advances_status_idx on public.cash_advances (status) where not archived;
create index cash_advances_retire_due_idx on public.cash_advances (retire_due) where not archived and retired_at is null;

-- Receipts for a cash advance (links to documents).
create table public.cash_advance_receipts (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  cash_advance_id uuid not null references public.cash_advances(id) on delete restrict,
  document_id uuid not null references public.documents(id) on delete restrict,
  amount      numeric(14,2) check (amount >= 0)
);
create unique index cash_advance_receipts_key on public.cash_advance_receipts (cash_advance_id, document_id) where not archived;

-- ── 11. transport_jobs ────────────────────────────────────────────────────
create table public.transport_jobs (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  container_id uuid references public.containers(id) on delete set null,
  transporter text not null,
  truck_no    text,
  driver_name text,
  driver_phone text,
  rate        numeric(14,2) check (rate >= 0),
  pickup_at   timestamptz,
  delivered_at timestamptz,
  delivery_address text,
  pod_doc_id  uuid references public.documents(id) on delete set null,
  status      public.transport_status not null default 'Planned',
  constraint transport_jobs_delivered_after_pickup check (delivered_at is null or pickup_at is null or delivered_at >= pickup_at)
);
create index transport_jobs_status_idx on public.transport_jobs (status) where not archived;

-- ── 12. warehouse_movements ───────────────────────────────────────────────
create table public.warehouse_movements (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid references public.shipments(id) on delete restrict,
  customer_id uuid not null references public.customers(id) on delete restrict,
  movement_type public.movement_type not null,
  item        text not null,
  quantity    numeric(14,3) not null,
  unit        text not null default 'pcs',
  location    text,
  condition_notes text,
  photo_file_id uuid references public.documents(id) on delete set null,
  moved_at    timestamptz not null default now(),
  handled_by  uuid references public.profiles(id) on delete set null,
  -- Receipts and dispatches are positive; adjustments may be + or −.
  constraint warehouse_movements_quantity check (
    (movement_type = 'Adjustment' and quantity <> 0) or (movement_type <> 'Adjustment' and quantity > 0))
);
create index warehouse_movements_customer_item_idx on public.warehouse_movements (customer_id, item);

-- ── 13. cost_lines ────────────────────────────────────────────────────────
create table public.cost_lines (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  category    public.cost_category not null,
  estimated_amount numeric(14,2),
  actual_amount    numeric(14,2),
  variance    numeric(14,2) generated always as (actual_amount - estimated_amount) stored,
  payment_request_id uuid references public.payment_requests(id) on delete set null,
  billable_to_customer boolean not null default true,
  variance_note text
);

-- ── 14. invoices ──────────────────────────────────────────────────────────
create table public.invoices (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  invoice_no  text not null unique,
  invoice_date date not null default current_date,
  currency    char(3) not null default 'GHS',
  amount      numeric(14,2) not null check (amount >= 0),
  due_date    date,
  amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0),
  paid_at     timestamptz,
  status      public.invoice_status not null default 'Draft'
);
create index invoices_status_idx on public.invoices (status) where not archived;
create index invoices_due_date_idx on public.invoices (due_date) where not archived and status in ('Issued', 'Part-paid', 'Overdue');

-- ── 15. exceptions ────────────────────────────────────────────────────────
create table public.exceptions (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid references public.shipments(id) on delete restrict,   -- optional
  type        public.exception_type not null,
  description text not null,
  raised_by   uuid references public.profiles(id) on delete set null,
  escalation_level smallint not null default 1 check (escalation_level between 1 and 4),
  owner_id    uuid references public.profiles(id) on delete set null,
  due         timestamptz,
  root_cause  public.root_cause,
  resolution  text,
  resolved_at timestamptz,
  cost_impact numeric(14,2),
  constraint exceptions_resolved_needs_resolution check (resolved_at is null or resolution is not null)
);
create index exceptions_open_idx on public.exceptions (escalation_level desc, due) where not archived and resolved_at is null;

-- ── 16. actions ───────────────────────────────────────────────────────────
create table public.actions (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  source      public.action_source not null,
  exception_id uuid references public.exceptions(id) on delete set null,  -- when source = Exception
  description text not null,
  owner_id    uuid references public.profiles(id) on delete set null,
  due         date,
  status      public.action_status not null default 'Open',
  completed_at timestamptz
);
create index actions_status_idx on public.actions (status) where not archived;

-- ── 17. settings ──────────────────────────────────────────────────────────
create table public.settings (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  key         text not null unique,
  value       jsonb not null,
  description text
);

-- ── 18. audit_log (append-only) ───────────────────────────────────────────
create table public.audit_log (
  id          uuid primary key default gen_random_uuid(),
  table_name  text not null,
  record_id   uuid not null,
  action      public.audit_action not null,
  old_values  jsonb,
  new_values  jsonb,
  user_id     uuid,          -- profile id of the person (null = system)
  auth_uid    uuid,          -- Supabase Auth user id
  at          timestamptz not null default now()
);
create index audit_log_record_idx on public.audit_log (table_name, record_id, at);
create index audit_log_user_idx on public.audit_log (user_id, at);
create index audit_log_at_idx on public.audit_log (at);

-- ── Index every foreign key column that is not indexed yet ───────────────
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass as tbl, a.attname as col, c.conrelid::regclass::text as tname
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.connamespace = 'public'::regnamespace
       and array_length(c.conkey, 1) = 1
       and not exists (select 1 from pg_index i
                        where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])
  loop
    execute format('create index %I on %s (%I)',
                   replace(r.tname, 'public.', '') || '_' || r.col || '_fk_idx', r.tbl, r.col);
  end loop;
end $$;

-- ===== 20261214000300_triggers.sql =====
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

-- ===== 20261214000400_views.sql =====
-- CONNEX ERP · 4/6 · Views
-- security_invoker = true: the reader's own row-level security applies.

-- Live container clocks (demurrage / detention counted to today while still running).
create view public.container_status with (security_invoker = true) as
select
  c.*,
  s.file_ref,
  case when c.gated_out_at is null and c.free_time_end is not null
       then c.free_time_end - current_date end                        as free_days_left,
  case when c.free_time_end is null then null
       else greatest(0, coalesce((c.gated_out_at at time zone 'UTC')::date, current_date) - c.free_time_end)
  end                                                                  as demurrage_days_to_date,
  case when c.empty_return_due is null or c.gated_out_at is null then null
       else greatest(0, coalesce((c.empty_returned_at at time zone 'UTC')::date, current_date) - c.empty_return_due)
  end                                                                  as detention_days_to_date
from public.containers c
join public.shipments s on s.id = c.shipment_id
where not c.archived;

-- One row per open file: the manager's overview.
create view public.open_shipments_overview with (security_invoker = true) as
with thresholds as (
  select
    coalesce((public.setting('thresholds.free_time') ->> 'amber_days')::int, 3)          as ft_amber,
    coalesce((public.setting('thresholds.free_time') ->> 'red_days')::int, 1)            as ft_red,
    coalesce((public.setting('thresholds.payment_deadline') ->> 'amber_hours')::int, 48) as pay_amber,
    coalesce((public.setting('thresholds.payment_deadline') ->> 'red_hours')::int, 24)   as pay_red
),
cont as (
  select shipment_id,
         count(*)                                         as containers,
         count(*) filter (where gated_out_at is null)     as containers_in_port,
         min(free_time_end) filter (where gated_out_at is null) as earliest_free_time_end
    from public.containers
   where not archived
   group by shipment_id
),
pay as (
  select shipment_id,
         count(*)                                          as open_payment_requests,
         count(*) filter (where priority = 'Critical')      as critical_payment_requests,
         min(deadline)                                     as earliest_payment_deadline,
         jsonb_agg(jsonb_build_object(
           'id', id, 'payee', payee, 'payee_type', payee_type, 'amount', amount,
           'currency', currency, 'deadline', deadline, 'priority', priority, 'status', status)
           order by deadline nulls last)                   as payment_requests
    from public.payment_requests
   where not archived and status in ('Draft', 'Submitted', 'Approved')
   group by shipment_id
),
pay_totals as (
  select shipment_id, jsonb_object_agg(currency, total) as open_payment_amounts
    from (select shipment_id, currency, sum(amount) as total
            from public.payment_requests
           where not archived and status in ('Draft', 'Submitted', 'Approved')
           group by shipment_id, currency) x
   group by shipment_id
)
select
  s.id, s.file_ref, s.service_type, s.mode, s.status,
  public.status_stage(s.status)            as stage,
  s.customer_id, cu.name                   as customer_name, cu.risk_rating,
  s.bl_or_awb_no, s.declaration_no, s.vessel_or_flight, s.eta, s.ata,
  s.assigned_officer_id, o.full_name       as assigned_officer_name,
  s.desk_lead_id, dl.full_name             as desk_lead_name,
  s.next_action, s.next_action_owner_id, na.full_name as next_action_owner_name, s.next_action_due,
  (s.next_action_due < now())              as next_action_overdue,
  s.delay_reason,
  s.currency, s.quoted_amount, s.estimated_cost, s.actual_cost, s.invoiced_amount, s.margin,
  coalesce(cont.containers, 0)             as containers,
  coalesce(cont.containers_in_port, 0)     as containers_in_port,
  cont.earliest_free_time_end,
  cont.earliest_free_time_end - current_date as free_days_left,
  case when cont.earliest_free_time_end is null then null
       when cont.earliest_free_time_end - current_date <= t.ft_red   then 'Red'
       when cont.earliest_free_time_end - current_date <= t.ft_amber then 'Amber'
       else 'Green' end                    as free_time_rag,
  coalesce(pay.open_payment_requests, 0)   as open_payment_requests,
  coalesce(pay.critical_payment_requests, 0) as critical_payment_requests,
  coalesce(pt.open_payment_amounts, '{}'::jsonb) as open_payment_amounts,
  pay.earliest_payment_deadline,
  case when pay.earliest_payment_deadline is null then null
       when pay.earliest_payment_deadline <= now() + make_interval(hours => t.pay_red)   then 'Red'
       when pay.earliest_payment_deadline <= now() + make_interval(hours => t.pay_amber) then 'Amber'
       else 'Green' end                    as payment_rag,
  coalesce(pay.payment_requests, '[]'::jsonb) as payment_requests,
  s.created_at, s.updated_at
from public.shipments s
cross join thresholds t
join public.customers cu      on cu.id = s.customer_id
left join public.profiles o   on o.id  = s.assigned_officer_id
left join public.profiles dl  on dl.id = s.desk_lead_id
left join public.profiles na  on na.id = s.next_action_owner_id
left join cont                on cont.shipment_id = s.id
left join pay                 on pay.shipment_id = s.id
left join pay_totals pt       on pt.shipment_id = s.id
where not s.archived and s.status <> 'Closed';

comment on view public.open_shipments_overview is
  'Open files with the earliest free-time end of containers still in port and all open payment requests (Draft / Submitted / Approved).';

-- ===== 20261214000500_security.sql =====
-- CONNEX ERP · 5/6 · Row-level security
-- Baseline: only signed-in staff with an ACTIVE profile can read or write.
-- Everyone sees every file. Nobody deletes (archive instead).
-- Settings and profiles: managers write. audit_log: managers read, nobody writes directly.

do $$
declare t text;
begin
  foreach t in array array[
    'customers', 'shipments', 'containers', 'documents', 'milestones', 'document_custody',
    'handovers', 'payment_requests', 'cash_advances', 'cash_advance_receipts', 'transport_jobs',
    'warehouse_movements', 'cost_lines', 'invoices', 'exceptions', 'actions']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "Active staff read" on public.%I for select to authenticated
                    using ((select public.is_active_user()))', t);
    execute format('create policy "Active staff add" on public.%I for insert to authenticated
                    with check ((select public.is_active_user()))', t);
    execute format('create policy "Active staff edit" on public.%I for update to authenticated
                    using ((select public.is_active_user())) with check ((select public.is_active_user()))', t);
  end loop;
end $$;

-- profiles
alter table public.profiles enable row level security;
create policy "Active staff read" on public.profiles for select to authenticated
  using ((select public.is_active_user()) or user_id = (select auth.uid()));
create policy "Managers add" on public.profiles for insert to authenticated
  with check ((select public.is_manager()));
create policy "Managers or self edit" on public.profiles for update to authenticated
  using ((select public.is_manager()) or user_id = (select auth.uid()))
  with check ((select public.is_manager()) or user_id = (select auth.uid()));

-- settings
alter table public.settings enable row level security;
create policy "Active staff read" on public.settings for select to authenticated
  using ((select public.is_active_user()));
create policy "Managers add" on public.settings for insert to authenticated
  with check ((select public.is_manager()));
create policy "Managers edit" on public.settings for update to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));

-- audit_log
alter table public.audit_log enable row level security;
create policy "Managers read" on public.audit_log for select to authenticated
  using ((select public.is_manager()));

-- Nothing for anonymous visitors.
revoke all on all tables in schema public from anon;
revoke execute on function public.advance_shipment(uuid, public.shipment_status, text, uuid) from public, anon;
grant execute on function public.advance_shipment(uuid, public.shipment_status, text, uuid) to authenticated;

-- ===== 20261214000600_settings_seed.sql =====
-- CONNEX ERP · 6/6 · Default settings (PLACEHOLDER values — the Operations Manager must confirm them)
-- Authority limits are in GHS. null = no limit; 0 = cannot approve.

insert into public.settings (key, value, description) values
('authority.payment_request',
 '{"currency":"GHS","limits":{"Officer":0,"Desk Lead":5000,"Finance":20000,"Operations Manager":50000,"Managing Director":null,"Admin":0,"Viewer":0}}',
 'Largest payment request each role may approve.'),
('authority.cash_advance',
 '{"currency":"GHS","limits":{"Officer":0,"Desk Lead":2000,"Finance":5000,"Operations Manager":10000,"Managing Director":null,"Admin":0,"Viewer":0}}',
 'Largest cash advance each role may approve.'),
('authority.cost_write_off',
 '{"currency":"GHS","limits":{"Officer":0,"Desk Lead":0,"Finance":1000,"Operations Manager":5000,"Managing Director":null,"Admin":0,"Viewer":0}}',
 'Largest unbillable cost each role may write off.'),
('authority.quote_discount',
 '{"unit":"percent","limits":{"Officer":0,"Desk Lead":5,"Finance":0,"Operations Manager":10,"Managing Director":null,"Admin":0,"Viewer":0}}',
 'Largest discount off the standard rate each role may give.'),
('authority.credit_extension',
 '{"unit":"days","limits":{"Officer":0,"Desk Lead":0,"Finance":15,"Operations Manager":30,"Managing Director":null,"Admin":0,"Viewer":0}}',
 'Extra credit days each role may grant a customer.'),
('cost_variance_pct', '10',
 'Flag a cost line when actual differs from estimate by more than this %.'),
('invoicing_days_after_delivery', '2',
 'Invoice must be issued within this many days of delivery.'),
('cash_advance_retire_hours', '48',
 'Cash advances must be retired within this many hours of issue.'),
('thresholds.free_time', '{"amber_days":3,"red_days":1}',
 'Container free time: amber at ≤ 3 days left, red at ≤ 1 day left (or passed).'),
('thresholds.payment_deadline', '{"amber_hours":48,"red_hours":24}',
 'Open payment requests: amber within 48 h of deadline, red within 24 h (or passed).'),
('thresholds.next_action', '{"amber_hours":0,"red_hours":24}',
 'Next action: amber once due, red when 24 h overdue.'),
('thresholds.invoice_overdue', '{"amber_days":0,"red_days":14}',
 'Customer invoices: amber once past due, red when 14 days past due.');

-- ===== 20261223000100_authority_and_storage.sql =====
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

-- ===== 20261223000200_steps_and_automation.sql =====
-- CONNEX ERP · 8 · Working steps, automation, price lists, comments, register import and folder intake
-- Adds to the approved tables; nothing in them is removed or renamed.

-- ── Customers: price list, free days, and the names found on their papers ─
alter table public.customers
  add column rate_card jsonb not null default '{}'::jsonb check (jsonb_typeof(rate_card) = 'object'),
  add column free_days integer check (free_days >= 0),
  add column aliases   text[] not null default '{}';
comment on column public.customers.aliases is 'Consignee names seen on documents, so the next folder matches by itself.';

-- ── Shipments: the working dates of the master register ──────────────────
alter table public.shipments
  add column register_no       text,           -- Shipment ID in the Excel register
  add column register_status   text,
  add column register_remarks  text,
  add column regime            text,           -- Transit, Transshipment …
  add column shipper           text,
  add column etd               date,
  add column container_spec    text,           -- "2 x 40", while container numbers are not known
  add column teu               numeric(7,2) check (teu >= 0),
  add column free_days         integer check (free_days >= 0),
  add column pre_alert_on      date,
  add column opened_on         date,
  add column permit_agencies   text,
  add column permits_applied_on    date,
  add column permits_approved_on   date,
  add column permit_status     text check (permit_status in ('Submitted', 'Approved', 'Partially Approved', 'Query', 'Rejected', 'N/A')),
  add column exemption_applied_on  date,
  add column exemption_approved_on date,
  add column exemption_status  text check (exemption_status in ('Submitted', 'Approved', 'Partially Approved', 'Query', 'Rejected', 'N/A')),
  add column boe_submitted_on  date,
  add column boe_assessed_on   date,
  add column boe_status        text check (boe_status in ('Submitted', 'Classification', 'Assessed', 'Post Entry', 'Correction Query', 'Appeal', 'Valuation', 'Risk Selectivity/Verification')),
  add column duty_paid_on      date,
  add column line_requested_on date,
  add column line_paid_on      date,
  add column trucks_requested_on date,
  add column trucks_received_on  date,
  add column truck_delay_days  integer check (truck_delay_days >= 0),
  add column cleared_on        date,
  add column invoice_sent_on   date,
  add column waiting_on        text check (waiting_on in ('Customer', 'Customer duty payment', 'Customs', 'Regulatory agency', 'Shipping line', 'Accounts', 'Transporter', 'Terminal', 'Internal')),
  add column blocked_reason    text,
  add column blocked_at        timestamptz,
  add column price_manual      boolean not null default false,
  add column next_step         text,
  add column next_action_auto  boolean not null default true,
  add column last_activity_at  timestamptz not null default now();
create unique index shipments_register_no_key on public.shipments (register_no) where register_no is not null;
create index shipments_pre_alert_idx on public.shipments (pre_alert_on);

-- ── Documents: original file name, fingerprint and what was read from it ─
alter table public.documents
  add column file_name text,
  add column file_size integer,
  add column sha256    text,
  add column extracted jsonb;
create index documents_sha256_idx on public.documents (sha256) where sha256 is not null;

-- ── Working steps ─────────────────────────────────────────────────────────
-- Completing a step means filling its date on the shipment. moves_to = the stage the file then reaches.
create table public.work_steps (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  key         text not null unique,
  position    smallint not null unique,
  label       text not null,
  action      text not null,                   -- what to tell the officer when this step is next
  date_column text not null,
  moves_to    public.shipment_status,
  services    public.service_type[] not null,
  optional    boolean not null default false,  -- may be marked "not needed"
  due_hours   integer not null check (due_hours > 0),
  done_by     text not null                    -- who usually does it
);

-- One row per step of a file: who started, who finished, how long it took.
create table public.shipment_steps (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  step        text not null references public.work_steps(key) on update cascade,
  started_at  timestamptz,
  started_by  uuid references public.profiles(id) on delete set null,
  completed_at timestamptz,                    -- when it was recorded; the working date is on the shipment
  completed_by uuid references public.profiles(id) on delete set null,
  skipped     boolean not null default false,
  note        text,
  unique (shipment_id, step)
);

create table public.comments (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  desk        public.desk,
  body        text not null check (length(body) between 1 and 4000)
);
create index comments_shipment_idx on public.comments (shipment_id, created_at desc);

create table public.import_runs (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  file_name   text not null,
  files_created integer not null default 0,
  files_updated integer not null default 0,
  files_skipped integer not null default 0,
  warnings    jsonb not null default '[]'::jsonb
);

create index shipment_steps_step_idx on public.shipment_steps (step);
create index shipment_steps_started_by_idx on public.shipment_steps (started_by);
create index shipment_steps_completed_by_idx on public.shipment_steps (completed_by);

insert into public.work_steps (position, key, label, action, date_column, moves_to, services, optional, due_hours, done_by) values
( 1, 'pre_alert',        'Pre-alert received', 'Record the date the pre-alert came in', 'pre_alert_on', null, '{Import,Export}', true, 24, 'Import desk'),
( 2, 'opened',           'File opened',        'Open the file', 'opened_on', null, '{Import,Export,Transport,Warehouse}', false, 24, 'Import desk'),
( 3, 'permits_applied',  'Permits applied',    'Apply for the permits', 'permits_applied_on', 'Permits & exemptions', '{Import,Export}', true, 24, 'Documentation'),
( 4, 'permits_approved', 'Permits approved',   'Follow up the permits with the agencies', 'permits_approved_on', null, '{Import,Export}', true, 120, 'Agencies'),
( 5, 'boe_submitted',    'BOE submitted',      'Submit the Bill of Entry in ICUMS', 'boe_submitted_on', 'Declared', '{Import,Export}', false, 24, 'Documentation'),
( 6, 'boe_assessed',     'BOE assessed',       'Follow up the BOE assessment with Customs', 'boe_assessed_on', 'Declared', '{Import,Export}', false, 72, 'Customs'),
( 7, 'duty_paid',        'Duty paid',          'Get the duty paid', 'duty_paid_on', 'Duty paid', '{Import}', true, 48, 'Customer'),
( 8, 'arrived',          'Arrived (ATA)',      'Confirm the arrival date', 'ata', null, '{Import}', false, 24, 'Shipping line'),
( 9, 'line_paid',        'Line paid, DO out',  'Pay the shipping line and collect the delivery order', 'line_paid_on', null, '{Import}', true, 48, 'Finance'),
(10, 'trucks_received',  'Trucks received',    'Get the trucks in place', 'trucks_received_on', null, '{Import,Export,Transport}', true, 24, 'Transporter'),
(11, 'cleared',          'Customs cleared',    'Clear the cargo out of the terminal', 'cleared_on', 'Released', '{Import,Export}', false, 48, 'Field officer'),
(12, 'delivered',        'Delivered (POD)',    'Deliver and get the POD signed', 'delivered_at', 'Delivered', '{Import,Export,Transport,Warehouse}', true, 48, 'Transporter'),
(13, 'invoiced',         'Invoiced',           'Invoice the customer', 'invoiced_at', 'Invoiced', '{Import,Export,Transport,Warehouse}', false, 24, 'Finance'),
(14, 'closed',           'File closed',        'Check the file and close it', 'closed_at', 'Closed', '{Import,Export,Transport,Warehouse}', false, 120, 'Finance');

insert into public.settings (key, value, description) values
('sla_targets',
 '{"boe_hours":72,"clearance_hours":48,"arrival_to_clear_days":7,"permit_days":5,"invoice_hours":24,"idle_days":5,"arrival_window_days":7,"default_free_days":14,"on_time_pct":95}',
 'Service targets used by the dashboard, the alerts and the Performance page.'),
('expected_documents',
 '{"Import":["Bill of Lading","Commercial Invoice","Packing List"],"Export":["Commercial Invoice","Packing List"],"Transport":["Waybill"],"Warehouse":[]}',
 'Papers listed as missing when a new file is opened. Air files expect an AWB, road files a waybill.')
on conflict (key) do nothing;

do $$
declare t text;
begin
  foreach t in array array['work_steps', 'shipment_steps', 'comments', 'import_runs'] loop
    execute format('create trigger a_set_row_meta before insert or update on public.%I
                    for each row execute function private.set_row_meta()', t);
    execute format('create trigger z_write_audit after insert or update or delete on public.%I
                    for each row execute function private.write_audit()', t);
  end loop;
end $$;

-- last_activity_at changes with every action, so it is left out of the change log.
create or replace function private.write_audit()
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
       and n.key not in ('updated_at', 'updated_by', 'last_activity_at');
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

-- ── The file moves by itself ──────────────────────────────────────────────
-- First step that still has to be done. Steps before the last stage reached are behind us.
create function private.next_step(s public.shipments, p_skipped text[])
returns text language sql stable set search_path = '' as $$
  with st as (
    select w.key, w.position, w.moves_to, (to_jsonb(s) ->> w.date_column) is not null as done
      from public.work_steps w
     where s.service_type = any (w.services) and not w.archived)
  select st.key from st
   where not st.done and st.key <> all (p_skipped)
     and st.position > coalesce((select max(d.position) from st d
                                  where d.moves_to is not null and (d.done or d.moves_to <= s.status)), 0)
   order by st.position limit 1
$$;

-- Guards only; dates are handled by shipment_autopilot below.
create or replace function private.protect_shipment()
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
  return new;
end $$;

create function private.shipment_autopilot()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.current_profile_id();
  v_register boolean := tg_op = 'INSERT' and new.register_no is not null;
  v_old jsonb := '{}'; v_new jsonb;
  v_skipped text[] := '{}';
  v_back boolean := false;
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
    if new.status = 'Permits & exemptions' then new.permits_applied_on := coalesce(new.permits_applied_on, current_date); end if;
    if new.status = 'Declared'  then new.boe_submitted_on := coalesce(new.boe_submitted_on, current_date); end if;
    if new.status = 'Duty paid' then new.duty_paid_on := coalesce(new.duty_paid_on, current_date); end if;
    if new.status = 'Released'  then new.cleared_on := coalesce(new.cleared_on, current_date); end if;
    if new.status = 'Delivered' then new.delivered_at := coalesce(new.delivered_at, now()); end if;
    if new.status = 'Invoiced'  then new.invoiced_at := coalesce(new.invoiced_at, now()); end if;
    if new.status = 'Closed'    then new.closed_at := coalesce(new.closed_at, now()); end if;
    if tg_op = 'UPDATE' and new.status < old.status then
      if new.status < 'Closed'    then new.closed_at := null; end if;
      if new.status < 'Invoiced'  then new.invoiced_at := null; end if;
      if new.status < 'Delivered' then new.delivered_at := null; end if;
      if new.status < 'Released'  then new.cleared_on := null; end if;
      if new.status < 'Duty paid' then new.duty_paid_on := null; end if;
      if new.status < 'Declared'  then new.boe_submitted_on := null; new.boe_assessed_on := null; end if;
      if new.status < 'Permits & exemptions' then new.permits_applied_on := null; new.permits_approved_on := null; end if;
    end if;
  else
    -- A date was entered or taken out: the stage follows.
    v_new := to_jsonb(new);
    for w in select * from public.work_steps x where x.moves_to is not null and not x.archived order by x.position loop
      if v_new ->> w.date_column is null and v_old ->> w.date_column is not null and w.moves_to = new.status then
        v_back := true;
      end if;
    end loop;
    if v_back then new.status := 'Documentation'; end if;
    for w in select * from public.work_steps x where x.moves_to is not null and not x.archived order by x.position loop
      if v_new ->> w.date_column is not null and w.moves_to > new.status
         and (v_back or v_old ->> w.date_column is null) then
        new.status := w.moves_to;
      end if;
    end loop;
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
end $$;
create trigger b_autopilot before insert or update on public.shipments
  for each row execute function private.shipment_autopilot();

-- The stage can now change without being typed, so look at every update.
create or replace trigger m_log_status_change after insert or update on public.shipments
  for each row execute function private.log_status_change();

-- Who finished which step, and when it was recorded.
create function private.record_steps()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.current_profile_id();
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  v_new jsonb := to_jsonb(new);
  w record;
begin
  if tg_op = 'INSERT' and new.register_no is not null then return null; end if;   -- dates from the register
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
end $$;
create trigger n_record_steps after insert or update on public.shipments
  for each row execute function private.record_steps();

-- Staff can start a step or mark it not needed. Completion only comes from the date on the file.
create function private.protect_step()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.current_profile_id();
begin
  if me is null or pg_trigger_depth() > 1 then return new; end if;
  if tg_op = 'INSERT' then
    new.completed_at := null; new.completed_by := null;
  else
    new.completed_at := old.completed_at; new.completed_by := old.completed_by;
    new.shipment_id := old.shipment_id; new.step := old.step;
  end if;
  if new.started_at is not null and (tg_op = 'INSERT' or old.started_at is null) then
    new.started_at := now(); new.started_by := me;
  elsif tg_op = 'UPDATE' and old.started_at is not null then
    new.started_at := old.started_at; new.started_by := old.started_by;
  end if;
  if new.skipped and not exists (select 1 from public.work_steps w where w.key = new.step and w.optional) then
    raise exception 'This step cannot be skipped';
  end if;
  return new;
end $$;
create trigger b_protect_step before insert or update on public.shipment_steps
  for each row execute function private.protect_step();

-- ── Things that happen elsewhere and move the file ───────────────────────
create function private.after_file_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.shipments;
  v_free integer;
  v_day date;
begin
  if new.shipment_id is null then return null; end if;
  if tg_table_name = 'shipment_steps' and pg_trigger_depth() > 1 then return null; end if;   -- came from the file itself
  select * into s from public.shipments x where x.id = new.shipment_id;

  if tg_table_name = 'documents' then
    -- The first customer paper is in: work on the documents has started.
    if s.status = 'Opened' and new.status in ('Received', 'Verified')
       and new.doc_type in ('Bill of Lading', 'AWB', 'Waybill', 'Commercial Invoice', 'Packing List') then
      update public.shipments x set status = 'Documentation' where x.id = s.id;
    end if;

  elsif tg_table_name = 'containers' then
    -- Every container has left the port: customs cleared.
    if s.cleared_on is null and new.gated_out_at is not null and s.service_type in ('Import', 'Export') then
      select max(c.gated_out_at)::date into v_day from public.containers c
       where c.shipment_id = s.id and not c.archived having bool_and(c.gated_out_at is not null);
      if v_day is not null then update public.shipments x set cleared_on = v_day where x.id = s.id; end if;
    end if;

  elsif tg_table_name = 'transport_jobs' then
    -- Enough delivered trucks for every container: delivered.
    if s.delivered_at is null and new.status = 'Delivered' then
      select max(j.delivered_at)::date into v_day from public.transport_jobs j
       where j.shipment_id = s.id and not j.archived and j.status <> 'Cancelled'
      having bool_and(j.status = 'Delivered')
         and count(*) >= (select count(*) from public.containers c where c.shipment_id = s.id and not c.archived);
      if v_day is not null then update public.shipments x set delivered_at = v_day where x.id = s.id; end if;
    end if;

  elsif tg_table_name = 'payment_requests' then
    -- The last open request to Customs or the line is paid: duty paid / line paid.
    if new.status = 'Paid' and tg_op = 'UPDATE' and old.status is distinct from new.status
       and not exists (select 1 from public.payment_requests p where p.shipment_id = s.id and p.payee_type = new.payee_type
                         and p.status in ('Draft', 'Submitted', 'Approved') and not p.archived) then
      if new.payee_type = 'Customs' and s.duty_paid_on is null then
        update public.shipments x set duty_paid_on = current_date where x.id = s.id;
      elsif new.payee_type = 'Shipping Line' and s.line_paid_on is null then
        update public.shipments x set line_paid_on = current_date where x.id = s.id;
      end if;
    end if;

  elsif tg_table_name = 'invoices' then
    if s.invoiced_at is null and new.status <> 'Draft' and s.status in ('Released', 'Delivered') then
      update public.shipments x set invoiced_at = now() where x.id = s.id;
    end if;

  elsif tg_table_name = 'shipment_steps' then
    null;                                       -- the touch below works out the next step again
  end if;

  if public.current_profile_id() is not null then
    update public.shipments x set last_activity_at = now() where x.id = s.id;
  end if;
  return null;
end $$;
do $$
declare t text;
begin
  foreach t in array array['documents', 'containers', 'transport_jobs', 'payment_requests', 'invoices', 'comments',
                           'handovers', 'cash_advances', 'exceptions', 'cost_lines'] loop
    execute format('create trigger n_file_event after insert or update on public.%I
                    for each row execute function private.after_file_event()', t);
  end loop;
end $$;
create trigger n_file_event after insert or update on public.shipment_steps
  for each row execute function private.after_file_event();

-- Containers take their arrival date and free days from the file and the customer.
create function private.container_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.current_profile_id() is null then return new; end if;
  select coalesce(new.discharge_date, s.ata),
         coalesce(new.free_days, s.free_days, c.free_days, (public.setting('sla_targets') ->> 'default_free_days')::int)
    into new.discharge_date, new.free_days
    from public.shipments s join public.customers c on c.id = s.customer_id where s.id = new.shipment_id;
  return new;
end $$;
create trigger c_container_defaults before insert on public.containers
  for each row execute function private.container_defaults();

create function private.shipment_children()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_doc text; v_type public.document_type;
begin
  if tg_op = 'UPDATE' then
    if new.ata is not null and old.ata is null then
      update public.containers c set discharge_date = new.ata
       where c.shipment_id = new.id and c.discharge_date is null and not c.archived;
    end if;
  elsif public.current_profile_id() is not null and new.register_no is null then
    -- A new file starts with its list of expected papers.
    for v_doc in select jsonb_array_elements_text(coalesce(public.setting('expected_documents') -> new.service_type::text, '[]')) loop
      v_type := case when v_doc = 'Bill of Lading' and new.mode = 'Air' then 'AWB'
                     when v_doc = 'Bill of Lading' and new.mode = 'Road' then 'Waybill'
                     else v_doc end::public.document_type;
      insert into public.documents (shipment_id, doc_type, status) values (new.id, v_type, 'Missing');
    end loop;
  end if;
  return null;
end $$;
create trigger o_shipment_children after insert or update on public.shipments
  for each row execute function private.shipment_children();

-- ── Price lists (rate cards) ──────────────────────────────────────────────
-- Revenue: per container by size, or by tier; plus per BL and per shipment.
-- Cost: per container, "minimum then per extra container", plus per shipment.
create function private.price_from_card(p_shipment uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.shipments; card jsonb; r jsonb; e jsonb; tier jsonb;
  n20 int; n40 int; nx int; n int; p20 numeric; p40 numeric; v_rev numeric; v_cost numeric;
begin
  select * into s from public.shipments x where x.id = p_shipment;
  select c.rate_card into card from public.customers c where c.id = s.customer_id;
  if s.price_manual or s.invoiced_amount is not null or coalesce(card, '{}') = '{}' then return; end if;

  select count(*) filter (where c.size_type like '20%'), count(*) filter (where c.size_type ~ '^4[05]'),
         count(*) filter (where c.size_type is null or c.size_type !~ '^(20|4[05])')
    into n20, n40, nx from public.containers c where c.shipment_id = s.id and not c.archived;
  if n20 + n40 + nx = 0 then
    select coalesce(sum(m[1]::int) filter (where m[2] = '20'), 0), coalesce(sum(m[1]::int) filter (where m[2] <> '20'), 0)
      into n20, n40 from regexp_matches(coalesce(s.container_spec, ''), '(\d{1,3})\s*[xX×]\s*(20|40|45)', 'g') m;
  end if;
  n := n20 + n40 + nx;
  if n = 0 then return; end if;

  r := coalesce(card -> 'revenue', '{}'); e := coalesce(card -> 'expense', '{}');
  p20 := coalesce((r ->> 'per20')::numeric, 0); p40 := coalesce((r ->> 'per40')::numeric, 0);
  if jsonb_array_length(coalesce(r -> 'tiers', '[]')) > 0 then
    select t.value into tier from jsonb_array_elements(r -> 'tiers') with ordinality t(value, i)
     where t.value ->> 'upTo' is null or n <= (t.value ->> 'upTo')::int order by t.i limit 1;
    if tier is null then tier := r -> 'tiers' -> -1; end if;
    p20 := coalesce((tier ->> 'per20')::numeric, 0); p40 := coalesce((tier ->> 'per40')::numeric, 0);
  end if;
  v_rev := n20 * p20 + n40 * p40 + nx * coalesce((r ->> 'perOther')::numeric, p40)
           + coalesce((r ->> 'perBL')::numeric, 0) + coalesce((r ->> 'perShipment')::numeric, 0);
  v_cost := n20 * coalesce((e ->> 'per20')::numeric, 0) + n40 * coalesce((e ->> 'per40')::numeric, 0)
            + nx * coalesce((e ->> 'perOther')::numeric, (e ->> 'per40')::numeric, 0)
            + case when coalesce((e ->> 'opsMin')::numeric, 0) > 0
                   then (e ->> 'opsMin')::numeric + (n - 1) * coalesce((e ->> 'opsPerExtra')::numeric, 0) else 0 end
            + coalesce((e ->> 'perShipment')::numeric, 0);

  perform set_config('connex.auto_price', 'on', true);
  update public.shipments x set
    currency = coalesce(card ->> 'currency', 'USD'),
    quoted_amount = round(v_rev, 2),
    estimated_cost = case when exists (select 1 from public.cost_lines l where l.shipment_id = s.id and not l.archived)
                          then x.estimated_cost else round(v_cost, 2) end
   where x.id = s.id;
  perform set_config('connex.auto_price', 'off', true);
end $$;

create function private.reprice_file()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.current_profile_id() is null then return null; end if;
  if tg_table_name = 'containers' then
    perform private.price_from_card(new.shipment_id);
  elsif not new.price_manual and (tg_op = 'INSERT'
        or (new.customer_id, new.container_spec, new.price_manual) is distinct from (old.customer_id, old.container_spec, old.price_manual)) then
    perform private.price_from_card(new.id);
  end if;
  return null;
end $$;
create trigger p_reprice_file after insert or update on public.containers
  for each row execute function private.reprice_file();
create trigger p_reprice_file after insert or update on public.shipments
  for each row execute function private.reprice_file();

-- Price every open file of one customer again after the price list changed.
create function public.reprice_customer(p_customer_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_id uuid; n int := 0;
begin
  if coalesce(public.current_role_name() not in ('Finance', 'Operations Manager', 'Managing Director', 'Admin'), true) then
    raise exception 'Only finance or a manager can change prices';
  end if;
  for v_id in select s.id from public.shipments s where s.customer_id = p_customer_id and not s.archived
                 and not s.price_manual and s.status not in ('Invoiced', 'Closed') loop
    perform private.price_from_card(v_id); n := n + 1;
  end loop;
  return n;
end $$;

-- Money that only finance or a manager may touch.
create function private.money_controls()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_role public.user_role := public.current_role_name();
begin
  if auth.uid() is null or v_role in ('Finance', 'Operations Manager', 'Managing Director', 'Admin') then return new; end if;
  if tg_table_name = 'invoices' then
    raise exception 'Only finance or a manager can raise or change invoices';
  elsif new.rate_card is distinct from (case when tg_op = 'UPDATE' then old.rate_card else '{}'::jsonb end) then
    raise exception 'Only finance or a manager can change a price list';
  end if;
  return new;
end $$;
create trigger d_money_controls before insert or update on public.invoices
  for each row execute function private.money_controls();
create trigger d_money_controls before insert or update on public.customers
  for each row execute function private.money_controls();

-- ── Folder intake: save one checked folder in a single step ──────────────
create function public.intake_save(p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_allowed constant text[] := array['mode', 'regime', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage',
    'port_of_loading', 'port_of_discharge', 'etd', 'eta', 'ata', 'shipper', 'cargo_description', 'hs_codes', 'packages',
    'weight_kg', 'declaration_no', 'container_spec', 'permit_agencies', 'assigned_officer_id', 'pre_alert_on',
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
    insert into public.shipments (customer_id, service_type, mode, file_ref)
    values (v_customer, (p ->> 'service_type')::public.service_type, (v_file ->> 'mode')::public.transport_mode, '')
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
    cleared_on = r.cleared_on, delivered_at = r.delivered_at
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

-- ── Everything the screens and reports need, one row per file ────────────
create view public.shipment_facts with (security_invoker = true) as
with cont as (
  select c.shipment_id, count(*) as containers, count(*) filter (where c.gated_out_at is null) as containers_in_port,
         min(c.free_time_end) filter (where c.gated_out_at is null) as earliest_free_time_end,
         sum(case when c.size_type like '20%' then 1 when c.size_type ~ '^4[05]' then 2 else 1 end) as teu,
         array_agg(c.container_no order by c.container_no) as container_nos
    from public.containers c where not c.archived group by c.shipment_id),
pay as (
  select p.shipment_id, count(*) as open_payments, count(*) filter (where p.status = 'Submitted') as payments_to_approve,
         min(p.deadline) as earliest_payment_deadline
    from public.payment_requests p where not p.archived and p.status in ('Draft', 'Submitted', 'Approved') group by p.shipment_id),
docs as (
  select d.shipment_id, count(*) as missing_documents
    from public.documents d where not d.archived and d.status in ('Missing', 'Rejected') group by d.shipment_id)
select
  s.id, s.file_ref, s.register_no, s.service_type, s.mode, s.regime, s.status, public.status_stage(s.status) as stage,
  s.customer_id, cu.name as customer_name, cu.risk_rating, coalesce(s.free_days, cu.free_days) as free_days,
  s.shipper, s.cargo_description, s.bl_or_awb_no, s.declaration_no, s.shipping_line_or_airline, s.vessel_or_flight, s.voyage,
  s.port_of_loading, s.port_of_discharge, s.etd, s.eta, s.ata, s.container_spec,
  greatest(coalesce(cont.teu, 0), coalesce(s.teu, 0)) as teu,
  coalesce(cont.containers, 0) as containers, coalesce(cont.containers_in_port, 0) as containers_in_port,
  cont.earliest_free_time_end, cont.container_nos,
  s.assigned_officer_id, o.full_name as assigned_officer_name, s.desk_lead_id,
  s.next_step, s.next_action, s.next_action_due, s.next_action_owner_id, na.full_name as next_action_owner_name,
  s.waiting_on, s.blocked_reason, s.blocked_at, s.delay_reason,
  s.pre_alert_on, s.opened_on, s.permit_agencies, s.permits_applied_on, s.permits_approved_on, s.permit_status,
  s.exemption_applied_on, s.exemption_approved_on, s.exemption_status,
  s.boe_submitted_on, s.boe_assessed_on, s.boe_status, s.duty_paid_on, s.line_requested_on, s.line_paid_on,
  s.trucks_requested_on, s.trucks_received_on, s.truck_delay_days, s.cleared_on, s.delivered_at, s.invoiced_at,
  s.invoice_sent_on, s.closed_at,
  s.currency, coalesce(s.invoiced_amount, s.quoted_amount) as revenue, coalesce(s.actual_cost, s.estimated_cost) as cost, s.margin,
  coalesce(pay.open_payments, 0) as open_payments, coalesce(pay.payments_to_approve, 0) as payments_to_approve, pay.earliest_payment_deadline,
  coalesce(docs.missing_documents, 0) as missing_documents,
  s.created_at, s.last_activity_at
from public.shipments s
join public.customers cu on cu.id = s.customer_id
left join public.profiles o  on o.id = s.assigned_officer_id
left join public.profiles na on na.id = s.next_action_owner_id
left join cont on cont.shipment_id = s.id
left join pay  on pay.shipment_id = s.id
left join docs on docs.shipment_id = s.id
where not s.archived;
comment on view public.shipment_facts is 'One row per file, open and closed, with its dates, containers, money and next step.';

-- ── Security for the new tables ───────────────────────────────────────────
alter table public.work_steps enable row level security;
alter table public.shipment_steps enable row level security;
alter table public.comments enable row level security;
alter table public.import_runs enable row level security;
create policy "Active staff read" on public.work_steps for select to authenticated using ((select public.is_active_user()));
create policy "Managers edit" on public.work_steps for update to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));
create policy "Active staff read" on public.shipment_steps for select to authenticated using ((select public.is_active_user()));
create policy "Active staff add" on public.shipment_steps for insert to authenticated with check ((select public.can_write()));
create policy "Active staff edit" on public.shipment_steps for update to authenticated
  using ((select public.can_write())) with check ((select public.can_write()));
create policy "Active staff read" on public.comments for select to authenticated using ((select public.is_active_user()));
create policy "Active staff add" on public.comments for insert to authenticated with check ((select public.can_write()));
create policy "Managers read" on public.import_runs for select to authenticated using ((select public.is_manager()));
create policy "Managers add" on public.import_runs for insert to authenticated with check ((select public.is_manager()));

revoke all on public.work_steps, public.shipment_steps, public.comments, public.import_runs, public.shipment_facts
  from public, anon, authenticated, service_role;
grant select on public.work_steps, public.shipment_steps, public.comments, public.import_runs, public.shipment_facts
  to authenticated, service_role;
grant update on public.work_steps to authenticated, service_role;
grant insert, update on public.shipment_steps to authenticated, service_role;
grant insert on public.comments, public.import_runs to authenticated, service_role;
revoke execute on function public.intake_save(jsonb), public.reprice_customer(uuid) from public, anon;
grant execute on function public.intake_save(jsonb), public.reprice_customer(uuid) to authenticated, service_role;

-- ── Files that were already in the system ────────────────────────────────
-- A next action that someone typed stays as it is.
update public.shipments set opened_on = created_at::date, last_activity_at = updated_at,
       next_action_auto = (next_action is null), price_manual = (quoted_amount is not null)
 where opened_on is null;

-- ── Every night: mark unpaid invoices and unretired cash as overdue ──────
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('connex-refresh-overdue', '5 0 * * *', 'select public.refresh_overdue()');
  end if;
exception when others then
  raise notice 'Nightly job not set up: %. The screens still work out overdue items themselves.', sqlerrm;
end $$;

-- ===== 20261224000100_stock_defaults_and_indexes.sql =====
-- Only adds: one view, two settings and five indexes. No existing record is changed.

-- ── Stock on hand, counted from every movement ever recorded ─────────────
-- security_invoker: the reader's own row-level security applies.
create view public.warehouse_stock with (security_invoker = true) as
select m.customer_id, c.name as customer_name, lower(m.item) as item_key, min(m.item) as item, m.unit,
       sum(case when m.movement_type = 'Dispatch' then -m.quantity else m.quantity end) as quantity,
       string_agg(distinct m.location, ', ') as locations,
       max(m.moved_at) as last_moved_at
  from public.warehouse_movements m
  join public.customers c on c.id = m.customer_id
 where not m.archived
 group by m.customer_id, c.name, lower(m.item), m.unit;

revoke all on public.warehouse_stock from public, anon, authenticated, service_role;
grant select on public.warehouse_stock to authenticated, service_role;

-- ── Values that used to be fixed in the program ──────────────────────────
insert into public.settings (key, value, description) values
  ('thresholds.margin', '{"amber_pct":80,"red_pct":65}', 'Customer margin on the Finance page: amber below the first %, red below the second.'),
  ('form_defaults', '{"port_of_discharge":"Tema","currency":"USD","regimes":["Transit","Transshipment","Warehousing","Free zone","Temporary import","Re-export"]}',
   'What a new file starts with, and the customs regimes to choose from.')
on conflict (key) do nothing;

-- ── Latest first: the lists on the Command Center and the Warehouse ──────
create index milestones_changed_at_idx on public.milestones (changed_at desc);
create index shipment_steps_completed_at_idx on public.shipment_steps (completed_at desc) where completed_at is not null;
create index comments_created_at_idx on public.comments (created_at desc) where not archived;
create index documents_received_at_idx on public.documents (received_at desc) where not archived;
create index warehouse_movements_moved_at_idx on public.warehouse_movements (moved_at desc) where not archived;

-- Row-level security is already on (migration 5). Repeated in plain form so the SQL Editor can see it.
alter table public.profiles enable row level security;
alter table public.customers enable row level security;
alter table public.shipments enable row level security;
alter table public.containers enable row level security;
alter table public.documents enable row level security;
alter table public.milestones enable row level security;
alter table public.document_custody enable row level security;
alter table public.handovers enable row level security;
alter table public.payment_requests enable row level security;
alter table public.cash_advances enable row level security;
alter table public.cash_advance_receipts enable row level security;
alter table public.transport_jobs enable row level security;
alter table public.warehouse_movements enable row level security;
alter table public.cost_lines enable row level security;
alter table public.invoices enable row level security;
alter table public.exceptions enable row level security;
alter table public.actions enable row level security;
alter table public.settings enable row level security;
alter table public.audit_log enable row level security;
alter table private.file_ref_counters enable row level security;
alter table public.work_steps enable row level security;
alter table public.shipment_steps enable row level security;
alter table public.comments enable row level security;
alter table public.import_runs enable row level security;

-- ===== 20261229000100_money_rules.sql =====
-- CONNEX ERP · 10 · Stricter money rules
-- 1. The person who asked for a payment cannot mark it paid.
-- 2. No new cash advance for an officer who has one overdue.
-- 3. A cash advance is retired with at least one receipt (unless nothing was spent).
-- 4. Only the Managing Director changes the approval limits, or decides who is Managing Director.
-- 5. Containers are red from 3 days before the end of free time.
-- Each rule is its own trigger, so the existing ones stay as they are. No existing payment, cash or staff record is changed.

-- ── 1. Asking and paying are two people ───────────────────────────────────
create function private.payment_needs_second_person()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;                    -- system / service role
  if new.status = 'Paid' and old.status is distinct from new.status
     and old.requested_by = public.current_profile_id() then
    raise exception 'You asked for this payment, so someone else must mark it paid';
  end if;
  return new;
end $$;
create trigger e_payment_second_person before update on public.payment_requests
  for each row execute function private.payment_needs_second_person();

-- ── 2 and 3. Cash advances ────────────────────────────────────────────────
-- Overdue is worked out from the time, so it is right even before the nightly job has run.
create function private.cash_advance_discipline()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;

  -- Checked when cash is asked for, and again when it is handed out.
  if tg_op = 'INSERT' or (new.status = 'Issued' and old.status = 'Requested') then
    -- One at a time per officer, so two requests at the same moment cannot both pass.
    perform 1 from public.profiles p where p.id = new.officer_id for no key update;
    if exists (select 1 from public.cash_advances c
                where c.officer_id = new.officer_id and c.id <> new.id and c.retired_at is null
                  and (c.status = 'Overdue' or (c.status = 'Issued' and c.retire_due < now()))) then
      raise exception 'This officer has an overdue cash advance. Retire it first';
    end if;
  end if;
  if tg_op = 'INSERT' then return new; end if;

  -- Hiding an advance must not be a way around retiring it.
  if new.archived and not old.archived and new.status in ('Issued', 'Overdue') then
    raise exception 'Retire this cash advance before archiving it';
  end if;

  if new.status = 'Retired' and coalesce(new.amount_spent, 0) > 0
     and (old.status <> 'Retired' or new.amount_spent is distinct from old.amount_spent)
     and not exists (select 1 from public.cash_advance_receipts r
                       join public.documents d on d.id = r.document_id
                      where r.cash_advance_id = new.id and not r.archived and d.file_path is not null) then
    raise exception 'Attach at least one receipt to retire this cash advance';
  end if;
  return new;
end $$;
create trigger e_cash_discipline before insert or update on public.cash_advances
  for each row execute function private.cash_advance_discipline();

-- ── 4. Approval limits belong to the Managing Director ────────────────────
create function public.is_managing_director()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_role_name() = 'Managing Director', false)
$$;
revoke execute on function public.is_managing_director() from public, anon, authenticated;
grant execute on function public.is_managing_director() to authenticated, service_role;

create function private.limits_need_md()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.is_managing_director() then return new; end if;
  if new.key like 'authority.%' or (tg_op = 'UPDATE' and old.key like 'authority.%') then
    raise exception 'Only the Managing Director can change approval limits';
  end if;
  return new;
end $$;
create trigger d_limits_need_md before insert or update on public.settings
  for each row execute function private.limits_need_md();

-- Otherwise a manager could simply make themselves Managing Director.
-- While there is no Managing Director who can sign in, a manager may appoint the first one.
create function private.md_appoints_md()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.is_managing_director() then return new; end if;
  if tg_op = 'UPDATE' and old.role = 'Managing Director' then
    if (new.role, new.active, new.archived, new.user_id, new.email)
       is not distinct from (old.role, old.active, old.archived, old.user_id, old.email) then return new; end if;
  elsif new.role <> 'Managing Director' then
    return new;
  end if;
  if exists (select 1 from public.profiles p
              where p.role = 'Managing Director' and p.active and not p.archived and p.user_id is not null) then
    raise exception 'Only the Managing Director can appoint or change a Managing Director';
  end if;
  return new;
end $$;
create trigger c_md_appoints_md before insert or update on public.profiles
  for each row execute function private.md_appoints_md();

-- Nor may a manager take over that login with a new password. The app calls this before every reset.
create or replace function public.log_password_reset(p_profile_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'Only a manager can reset a password'; end if;
  if not public.is_managing_director()
     and exists (select 1 from public.profiles p where p.id = p_profile_id and p.role = 'Managing Director' and p.user_id is not null) then
    raise exception 'Only a Managing Director can reset this password';
  end if;
  insert into public.audit_log (table_name, record_id, action, new_values, user_id, auth_uid)
  values ('profiles', p_profile_id, 'update', '{"password": "reset by a manager"}',
          public.current_profile_id(), auth.uid());
end $$;

-- ── 5. Red within 3 days of demurrage ─────────────────────────────────────
-- Amber moves to 5 days, so there is still a warning before red.
update public.settings
   set value = value || jsonb_build_object('red_days', 3, 'amber_days', greatest((value ->> 'amber_days')::numeric, 5)),
       description = 'Container free time: amber at ≤ 5 days left, red at ≤ 3 days left (or passed).'
 where key = 'thresholds.free_time' and (value ->> 'red_days')::numeric < 3;

-- ===== 20261229000200_responsible_and_proof.sql =====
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

-- ===== 20261229000300_fourteen_statuses.sql =====
-- CONNEX ERP · 12 · The 14 statuses of a file
-- The 9 stage names become the 14 agreed names. The 14 working steps, their dates, the notes and the history stay.
-- Files and history already in the system are given the new name that says the same thing.

-- ── New list of statuses ──────────────────────────────────────────────────
-- Two views read the status. They are put back below exactly as they were.
create temporary table saved_views as
select c.relname::text as name, pg_get_viewdef(c.oid) as body, obj_description(c.oid, 'pg_class') as about
  from pg_class c where c.oid in ('public.open_shipments_overview'::regclass, 'public.shipment_facts'::regclass);
drop view public.open_shipments_overview, public.shipment_facts;
drop function public.advance_shipment(uuid, public.shipment_status, text, uuid);
alter table public.milestones drop column stage;
drop function public.status_stage(public.shipment_status);
alter type public.shipment_status rename to shipment_status_before;

-- Order matters: stage number = position.
create type public.shipment_status as enum (
  'New',
  'Documents Pending',
  'Documentation in Progress',
  'Assessment Completed',
  'Payment Pending',
  'Clearance in Progress',
  'Release Pending',
  'Released',
  'Transport Arranged',
  'In Transit',
  'Delivered',
  'Invoicing Pending',
  'Invoiced',
  'Closed');

alter table public.shipments alter column status drop default;
alter table public.shipments alter column status type public.shipment_status using (case status::text
    when 'Opened' then 'New' when 'Documentation' then 'Documentation in Progress' when 'Permits & exemptions' then 'Documentation in Progress'
    when 'Declared' then case when boe_assessed_on is null then 'Documentation in Progress' else 'Assessment Completed' end
    when 'Duty paid' then case when line_paid_on is null then 'Clearance in Progress' else 'Release Pending' end
    else status::text end)::public.shipment_status;
alter table public.shipments alter column status set default 'New';
alter table public.milestones
  alter column status_from type public.shipment_status using (case status_from::text
    when 'Opened' then 'New' when 'Documentation' then 'Documentation in Progress' when 'Permits & exemptions' then 'Documentation in Progress'
    when 'Declared' then 'Documentation in Progress'
    when 'Duty paid' then 'Clearance in Progress'
    else status_from::text end)::public.shipment_status,
  alter column status_to type public.shipment_status using (case status_to::text
    when 'Opened' then 'New' when 'Documentation' then 'Documentation in Progress' when 'Permits & exemptions' then 'Documentation in Progress'
    when 'Declared' then 'Documentation in Progress'
    when 'Duty paid' then 'Clearance in Progress'
    else status_to::text end)::public.shipment_status;
alter table public.work_steps alter column moves_to type public.shipment_status using (case moves_to::text
    when 'Opened' then 'New' when 'Documentation' then 'Documentation in Progress' when 'Permits & exemptions' then 'Documentation in Progress'
    when 'Declared' then 'Documentation in Progress'
    when 'Duty paid' then 'Clearance in Progress'
    else moves_to::text end)::public.shipment_status;
update public.work_steps set moves_to = 'Assessment Completed' where key = 'boe_assessed';
drop type public.shipment_status_before;

-- Stage number (1-14) of a status.
create function public.status_stage(s public.shipment_status)
returns smallint language sql immutable parallel safe set search_path = '' as $$
  select case s
    when 'New' then 1 when 'Documents Pending' then 2 when 'Documentation in Progress' then 3 when 'Assessment Completed' then 4
    when 'Payment Pending' then 5 when 'Clearance in Progress' then 6 when 'Release Pending' then 7 when 'Released' then 8
    when 'Transport Arranged' then 9 when 'In Transit' then 10 when 'Delivered' then 11 when 'Invoicing Pending' then 12
    when 'Invoiced' then 13 when 'Closed' then 14 end::smallint
$$;
alter table public.milestones add column stage smallint generated always as (public.status_stage(status_to)) stored;

do $$
declare v record;
begin
  for v in select * from saved_views loop
    execute format('create view public.%I with (security_invoker = true) as %s', v.name, v.body);
    execute format('comment on view public.%I is %L', v.name, v.about);
  end loop;
end $$;
drop table saved_views;

-- ── When a file gets which status ─────────────────────────────────────────
-- What comes next: steps that belong to an earlier stage are behind us.
create or replace function private.next_step(s public.shipments, p_skipped text[])
returns text language sql stable set search_path = '' as $$
  with st as (
    select w.key, w.position, w.moves_to, (to_jsonb(s) ->> w.date_column) is not null as done
      from public.work_steps w
     where s.service_type = any (w.services) and not w.archived)
  select st.key from st
   where not st.done and st.key <> all (p_skipped)
     and st.position > coalesce((select max(d.position) from st d
                                  where (d.moves_to is not null and (d.done or d.moves_to < s.status))
                                     or (d.key = 'trucks_received' and s.status >= 'In Transit')), 0)
   order by st.position limit 1
$$;

-- Unchanged, except for the names and the shipping line (Release Pending).
create or replace function private.shipment_autopilot()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.current_profile_id();
  v_register boolean := tg_op = 'INSERT' and new.register_no is not null;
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
end $$;

-- Statuses that come from other records: duty requested, truck booked, truck on the road, invoice being prepared.
create function private.follow_on(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.shipments;
  v_road boolean;
  v_to public.shipment_status;
  v_why text;
begin
  select * into s from public.shipments x where x.id = p_id;
  if s.archived then return; end if;
  -- Transport and warehouse files have no customs clearance to wait for.
  v_road := s.status >= 'Released' or s.service_type in ('Transport', 'Warehouse');

  if s.status = 'Assessment Completed' and s.duty_paid_on is null then
    select 'Payment Pending', format('Duty payment requested: %s %s to %s', p.currency, p.amount, p.payee) into v_to, v_why
      from public.payment_requests p where p.shipment_id = s.id and not p.archived and p.payee_type = 'Customs'
       and p.status in ('Submitted', 'Approved') order by p.created_at desc limit 1;
  elsif v_road and s.status < 'In Transit' then
    select case when j.status = 'Planned' then 'Transport Arranged' else 'In Transit' end::public.shipment_status,
           case when j.status = 'Planned' then 'Truck booked: ' else 'Truck on the road: ' end || concat_ws(', ', j.transporter, j.truck_no)
      into v_to, v_why
      from public.transport_jobs j where j.shipment_id = s.id and not j.archived and j.status <> 'Cancelled'
     order by (j.status = 'Planned'), j.created_at desc limit 1;
    if v_to is null and s.trucks_received_on is not null then
      v_to := 'Transport Arranged'; v_why := 'Trucks received on ' || to_char(s.trucks_received_on, 'DD/MM/YYYY');
    end if;
  elsif s.status = 'Delivered' then
    select 'Invoicing Pending', 'Invoice ' || i.invoice_no || ' is being prepared' into v_to, v_why
      from public.invoices i where i.shipment_id = s.id and not i.archived and i.status = 'Draft' order by i.created_at desc limit 1;
  end if;

  if v_to > s.status then
    update public.shipments x set status = v_to, status_note = v_why where x.id = s.id;
  end if;
end $$;

-- The other record may have been there first, so look again when a file moves forward. Moving back is left alone.
create function private.after_status_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.follow_on(new.id);
  elsif new.status > old.status or (new.trucks_received_on is not null and old.trucks_received_on is null) then
    perform private.follow_on(new.id);
  end if;
  return null;
end $$;
create trigger o_follow_on after insert or update on public.shipments
  for each row execute function private.after_status_change();

create or replace function private.after_file_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.shipments;
  v_papers constant public.document_type[] := '{Bill of Lading,AWB,Waybill,Commercial Invoice,Packing List}';
  v_in boolean;
  v_left text;
  v_day date;
  v_proof uuid;
begin
  if new.shipment_id is null then return null; end if;
  if tg_table_name = 'shipment_steps' and pg_trigger_depth() > 1 then return null; end if;   -- came from the file itself
  select * into s from public.shipments x where x.id = new.shipment_id;

  if tg_table_name = 'documents' then
    -- The customer's papers: some are in and some are missing, or all of them are in.
    if s.status in ('New', 'Documents Pending') and new.doc_type = any (v_papers) then
      select bool_or(t.got), string_agg(t.doc_type::text, ', ' order by t.doc_type) filter (where not t.got) into v_in, v_left
        from (select d.doc_type, bool_or(d.status in ('Received', 'Verified')) as got from public.documents d
               where d.shipment_id = s.id and not d.archived and d.doc_type = any (v_papers) group by d.doc_type) t;
      if v_in and (v_left is null or s.status = 'New') then
        update public.shipments x set
          status = case when v_left is null then 'Documentation in Progress' else 'Documents Pending' end::public.shipment_status,
          status_note = case when new.status in ('Received', 'Verified') and not new.archived then new.doc_type || ' received. ' else '' end
                        || coalesce('Still missing: ' || v_left, 'No customer paper is missing'),
          status_evidence_id = case when new.status in ('Received', 'Verified') and new.file_path is not null and not new.archived then new.id end
         where x.id = s.id;
      end if;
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
        update public.shipments x set line_paid_on = current_date,
               status_note = format('Payment to %s recorded as paid: %s %s', new.payee, new.currency, new.amount) where x.id = s.id;
      end if;
    end if;

  elsif tg_table_name = 'invoices' then
    if s.invoiced_at is null and new.status <> 'Draft' and s.status < 'Invoiced'
       and s.status >= (case when s.service_type in ('Import', 'Export') then 'Released' else 'Delivered' end)::public.shipment_status then
      update public.shipments x set invoiced_at = now(), status_note = 'Invoice ' || new.invoice_no || ' issued' where x.id = s.id;
    end if;

  elsif tg_table_name = 'shipment_steps' then
    null;                                       -- the touch below works out the next step again
  end if;

  if tg_table_name in ('payment_requests', 'transport_jobs', 'invoices') then perform private.follow_on(s.id); end if;

  if public.current_profile_id() is not null then
    update public.shipments x set last_activity_at = now() where x.id = s.id;
  end if;
  return null;
end $$;

-- ── History ───────────────────────────────────────────────────────────────
-- Two changes in one save each keep their own time, so they stay in order.
create or replace function private.milestone_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.current_profile_id();
begin
  if me is not null then
    new.changed_by := me;
    new.changed_at := clock_timestamp();
  end if;
  return new;
end $$;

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
    insert into public.milestones (shipment_id, status_from, status_to, changed_at, note, evidence_file_id)
    values (new.id, old.status, new.status, clock_timestamp(), v_why ->> 'note', (v_why ->> 'file')::uuid);
  end if;
  return null;
end $$;

create or replace function private.milestone_needs_proof()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;                    -- system / service role
  if tg_op = 'UPDATE' then raise exception 'The status history cannot be changed'; end if;
  new.note := nullif(trim(new.note), '');
  if new.note is null and new.evidence_file_id is null and (new.status_from is not null or new.status_to <> 'New') then
    raise exception 'Say why the status changes: write a note or add a file';
  end if;
  if new.evidence_file_id is not null and not exists (select 1 from public.documents d
       where d.id = new.evidence_file_id and d.shipment_id = new.shipment_id and d.file_path is not null and not d.archived) then
    raise exception 'The evidence must be a paper on this file';
  end if;
  return new;
end $$;

-- Moves a file with a note or a file. The reason travels with the change, like everywhere else.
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
  update public.shipments set status = p_status, status_note = p_note, status_evidence_id = p_evidence_file_id where id = p_shipment_id;
  select m.id into v_id from public.milestones m
   where m.shipment_id = p_shipment_id and m.status_to = p_status order by m.changed_at desc limit 1;
  return v_id;
end $$;

-- ── Same access as before ─────────────────────────────────────────────────
revoke all on public.open_shipments_overview, public.shipment_facts from public, anon, authenticated, service_role;
grant select on public.open_shipments_overview, public.shipment_facts to authenticated, service_role;
revoke execute on function public.status_stage(public.shipment_status), public.advance_shipment(uuid, public.shipment_status, text, uuid) from public, anon;
grant execute on function public.status_stage(public.shipment_status), public.advance_shipment(uuid, public.shipment_status, text, uuid) to authenticated, service_role;

-- Open files take the finer status when a duty request, a truck or a draft invoice is already there,
-- and the next step is worked out again.
do $$
declare v uuid;
begin
  for v in select s.id from public.shipments s where not s.archived and s.status < 'Invoiced' loop
    perform private.follow_on(v);
    update public.shipments set status = status where id = v;
  end loop;
end $$;

-- ===== 20261229000400_five_roles.sql =====
-- Step 4: five new roles, each with its own limits.
--   Support Team Leader  works on every file like an officer and shares out the work
--   Documentation        papers, permits and BOE steps
--   Customer Service     customers, comments, asking for papers
--   Field Clerk          containers, trucks, deliveries, photos, own cash advances; sees no prices
--   Invoicing officer    cost lines and invoices
-- None of them approves or pays. The roles that were already there keep exactly what they had.
-- A new role name cannot be used in the transaction that adds it, so the rules compare names as text.

alter type public.user_role add value if not exists 'Support Team Leader' after 'Desk Lead';
alter type public.user_role add value if not exists 'Documentation Officer' after 'Officer';
alter type public.user_role add value if not exists 'Customer Service Officer' after 'Documentation Officer';
alter type public.user_role add value if not exists 'Field Clerk' after 'Customer Service Officer';
alter type public.user_role add value if not exists 'Invoicing Officer' after 'Field Clerk';

-- ── Who may work on what ──────────────────────────────────────────────────
create or replace function public.can_work(p_area text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_role text := public.current_role_name()::text;
begin
  if v_role is null or v_role = 'Viewer' then return false; end if;
  return case v_role
    when 'Documentation Officer'    then p_area in ('file', 'papers', 'check_papers')
    when 'Customer Service Officer' then p_area in ('file', 'papers', 'customers')
    when 'Field Clerk'              then p_area in ('papers', 'field')
    when 'Invoicing Officer'        then p_area in ('file', 'costs')
    else true end;                                                  -- everyone else: as before
end $$;

create or replace function public.can_see_prices()
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce(public.current_role_name()::text <> 'Field Clerk', false);
end $$;

/* Papers that show amounts stay closed to a Field Clerk, unless they added the paper themselves. */
create or replace function public.can_see_paper(p_id uuid, p_type text, p_by uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if public.can_see_prices() then return true; end if;
  if public.current_role_name() is null then return false; end if;
  return coalesce(p_by = public.current_profile_id(), false)
      or (p_type not in ('Commercial Invoice', 'Assessment', 'Receipt')
          and not exists (select 1 from public.payment_requests p where p_id in (p.supporting_doc_id, p.receipt_doc_id)));
end $$;

/* The parts of a file a role may change by hand. Null: all of it. */
create or replace function private.file_parts(p_role text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_role
    when 'Documentation Officer' then array[
      'mode', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage', 'port_of_loading', 'port_of_discharge', 'eta', 'etd',
      'cargo_description', 'hs_codes', 'packages', 'weight_kg', 'shipper', 'container_spec', 'regime',
      'permit_agencies', 'permits_applied_on', 'permits_approved_on', 'permit_status',
      'exemption_applied_on', 'exemption_approved_on', 'exemption_status',
      'declaration_no', 'boe_submitted_on', 'boe_assessed_on', 'boe_status']
    when 'Customer Service Officer' then '{}'::text[]
    when 'Field Clerk' then '{}'::text[]
    when 'Invoicing Officer' then array['estimated_cost', 'actual_cost', 'invoiced_amount', 'invoiced_at', 'invoice_sent_on']
  end::text[] || case when p_role in ('Documentation Officer', 'Customer Service Officer', 'Field Clerk', 'Invoicing Officer') then array['next_action', 'next_action_owner_id', 'next_action_due', 'delay_reason', 'waiting_on', 'blocked_reason',
               'status_note', 'status_evidence_id'] end
$$;

-- ── Limits inside a file ──────────────────────────────────────────────────
/* Runs before every other rule on the file, so it sees only what the person typed.
   Changes the system makes by itself (last truck delivered, invoice issued) come from another trigger and pass. */
create or replace function private.role_file_parts()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_role text := public.current_role_name()::text; v_parts text[] := private.file_parts(v_role); v_no text;
begin
  if auth.uid() is null or v_parts is null or pg_trigger_depth() > 1 then return new; end if;
  select string_agg(replace(n.key, '_', ' '), ', ' order by n.key) into v_no
    from jsonb_each(to_jsonb(new)) n
   where n.key <> 'margin' and n.key <> all (v_parts) and n.value is distinct from to_jsonb(old) -> n.key;
  if v_no is not null then raise exception 'Your role (%) cannot change this on a file: %', v_role, v_no; end if;
  return new;
end $$;
create trigger a0_role_file_parts before update on public.shipments for each row execute function private.role_file_parts();

create or replace function private.role_steps()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_role text := public.current_role_name()::text; v_parts text[] := private.file_parts(v_role);
begin
  if auth.uid() is null or v_parts is null or pg_trigger_depth() > 1 then return new; end if;
  if not exists (select 1 from public.work_steps w where w.key = new.step and w.date_column = any (v_parts)) then
    raise exception 'Your role (%) cannot record this step', v_role;
  end if;
  return new;
end $$;
create trigger a0_role_steps before insert or update on public.shipment_steps for each row execute function private.role_steps();

create or replace function private.role_papers()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.can_work('check_papers') then return new; end if;
  if new.status in ('Verified', 'Rejected') and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    raise exception 'Only documentation, an officer or a manager can verify or reject a paper';
  end if;
  if tg_op = 'UPDATE' and (new.archived is distinct from old.archived or new.shipment_id is distinct from old.shipment_id
       or new.doc_type is distinct from old.doc_type or (old.file_path is not null and new.file_path is distinct from old.file_path)) then
    raise exception 'Only documentation, an officer or a manager can change a paper that is already in';
  end if;
  return new;
end $$;
create trigger a0_role_papers before insert or update on public.documents for each row execute function private.role_papers();

-- ── Money ─────────────────────────────────────────────────────────────────
-- Invoicing officers raise and change invoices. Money received stays with finance and the managers.
create or replace function private.money_controls()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_role text := public.current_role_name()::text;
begin
  if auth.uid() is null or v_role in ('Finance', 'Operations Manager', 'Managing Director', 'Admin') then return new; end if;
  if tg_table_name = 'invoices' then
    if v_role is distinct from 'Invoicing Officer' then raise exception 'Only invoicing, finance or a manager can raise or change invoices'; end if;
    if new.amount_paid is distinct from (case when tg_op = 'UPDATE' then old.amount_paid else 0 end)
       or (new.status in ('Paid', 'Part-paid') and (tg_op = 'INSERT' or new.status is distinct from old.status)) then
      raise exception 'Only finance or a manager can record money received';
    end if;
  elsif new.rate_card is distinct from (case when tg_op = 'UPDATE' then old.rate_card else '{}'::jsonb end) then
    raise exception 'Only finance or a manager can change a price list';
  end if;
  return new;
end $$;

-- Whatever the limits say, these five roles never approve.
create or replace function private.assert_within_limit(p_setting text, p_amount numeric, p_currency text)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_role public.user_role := public.current_role_name();
  v_limits jsonb := public.setting(p_setting) -> 'limits';
  v_rate numeric := (public.setting('fx_to_ghs') ->> p_currency)::numeric;
  v_ghs numeric;
begin
  if auth.uid() is null then return; end if;                       -- system / service role
  if v_role is null then raise exception 'Your account is not active'; end if;
  if v_role::text in ('Support Team Leader', 'Documentation Officer', 'Customer Service Officer', 'Field Clerk', 'Invoicing Officer') then
    raise exception 'Your role (%) does not approve payments', v_role;
  end if;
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

-- ── Files, customers and trucks without prices ────────────────────────────
/* A Field Clerk cannot read these tables at all. They read the same rows here, with the amounts taken out.
   For every other role these return nothing: they read the tables. */
create or replace function public.field_files(p_id uuid default null)
returns setof public.shipments language sql stable security definer rows 1 set search_path = '' as $$
  select (jsonb_populate_record(s, '{"quoted_amount":null,"estimated_cost":null,"actual_cost":null,"invoiced_amount":null,"margin":null}')).*
    from public.shipments s
   where (select public.current_role_name()::text = 'Field Clerk') and (p_id is null or s.id = p_id)
$$;
create or replace function public.field_customers(p_id uuid default null)
returns setof public.customers language sql stable security definer rows 1 set search_path = '' as $$
  select (jsonb_populate_record(c, '{"rate_card":{},"credit_terms_days":0,"notes":null}')).*
    from public.customers c
   where (select public.current_role_name()::text = 'Field Clerk') and (p_id is null or c.id = p_id)
$$;
create or replace function public.field_trucks(p_shipment_id uuid)
returns setof public.transport_jobs language sql stable security definer set search_path = '' as $$
  select (jsonb_populate_record(j, '{"rate":null}')).*
    from public.transport_jobs j
   where (select public.current_role_name()::text = 'Field Clerk') and j.shipment_id = p_shipment_id
$$;

/* Moves a truck on for a Field Clerk, who cannot read the row because of its rate. */
create or replace function public.field_truck_step(p_id uuid, p_status public.transport_status, p_at timestamptz default null, p_pod_doc_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_at timestamptz := coalesce(p_at, now()); j public.transport_jobs;
begin
  if not public.can_work('field') then raise exception 'Your role cannot update trucks'; end if;
  select * into j from public.transport_jobs x where x.id = p_id and not x.archived for update;
  if not found then raise exception 'That truck is no longer on the file'; end if;
  if p_pod_doc_id is not null and not exists (select 1 from public.documents d
       where d.id = p_pod_doc_id and d.shipment_id = j.shipment_id and not d.archived) then
    raise exception 'The proof of delivery must be a paper on this file';
  end if;
  update public.transport_jobs x set status = p_status,
         pickup_at = case when p_status in ('Dispatched', 'In transit') then v_at else x.pickup_at end,
         delivered_at = case when p_status = 'Delivered' then v_at else x.delivered_at end,
         pod_doc_id = case when p_status = 'Delivered' then coalesce(p_pod_doc_id, x.pod_doc_id) else x.pod_doc_id end
   where x.id = p_id;
end $$;

-- The same views as before. A Field Clerk gets the rows from the functions above.
create or replace view public.shipment_facts with (security_invoker = true) as
 WITH cont AS (
         SELECT c.shipment_id,
            count(*) AS containers,
            count(*) FILTER (WHERE c.gated_out_at IS NULL) AS containers_in_port,
            min(c.free_time_end) FILTER (WHERE c.gated_out_at IS NULL) AS earliest_free_time_end,
            sum(
                CASE
                    WHEN c.size_type ~~ '20%'::text THEN 1
                    WHEN c.size_type ~ '^4[05]'::text THEN 2
                    ELSE 1
                END) AS teu,
            array_agg(c.container_no ORDER BY c.container_no) AS container_nos
           FROM public.containers c
          WHERE NOT c.archived
          GROUP BY c.shipment_id
        ), pay AS (
         SELECT p.shipment_id,
            count(*) AS open_payments,
            count(*) FILTER (WHERE p.status = 'Submitted'::public.payment_status) AS payments_to_approve,
            min(p.deadline) AS earliest_payment_deadline
           FROM public.payment_requests p
          WHERE NOT p.archived AND (p.status = ANY (ARRAY['Draft'::public.payment_status, 'Submitted'::public.payment_status, 'Approved'::public.payment_status]))
          GROUP BY p.shipment_id
        ), docs AS (
         SELECT d.shipment_id,
            count(*) AS missing_documents
           FROM public.documents d
          WHERE NOT d.archived AND (d.status = ANY (ARRAY['Missing'::public.document_status, 'Rejected'::public.document_status]))
          GROUP BY d.shipment_id
        )
 SELECT s.id,
    s.file_ref,
    s.register_no,
    s.service_type,
    s.mode,
    s.regime,
    s.status,
    public.status_stage(s.status) AS stage,
    s.customer_id,
    cu.name AS customer_name,
    cu.risk_rating,
    COALESCE(s.free_days, cu.free_days) AS free_days,
    s.shipper,
    s.cargo_description,
    s.bl_or_awb_no,
    s.declaration_no,
    s.shipping_line_or_airline,
    s.vessel_or_flight,
    s.voyage,
    s.port_of_loading,
    s.port_of_discharge,
    s.etd,
    s.eta,
    s.ata,
    s.container_spec,
    GREATEST(COALESCE(cont.teu, 0::bigint)::numeric, COALESCE(s.teu, 0::numeric)) AS teu,
    COALESCE(cont.containers, 0::bigint) AS containers,
    COALESCE(cont.containers_in_port, 0::bigint) AS containers_in_port,
    cont.earliest_free_time_end,
    cont.container_nos,
    s.assigned_officer_id,
    o.full_name AS assigned_officer_name,
    s.desk_lead_id,
    s.next_step,
    s.next_action,
    s.next_action_due,
    s.next_action_owner_id,
    na.full_name AS next_action_owner_name,
    s.waiting_on,
    s.blocked_reason,
    s.blocked_at,
    s.delay_reason,
    s.pre_alert_on,
    s.opened_on,
    s.permit_agencies,
    s.permits_applied_on,
    s.permits_approved_on,
    s.permit_status,
    s.exemption_applied_on,
    s.exemption_approved_on,
    s.exemption_status,
    s.boe_submitted_on,
    s.boe_assessed_on,
    s.boe_status,
    s.duty_paid_on,
    s.line_requested_on,
    s.line_paid_on,
    s.trucks_requested_on,
    s.trucks_received_on,
    s.truck_delay_days,
    s.cleared_on,
    s.delivered_at,
    s.invoiced_at,
    s.invoice_sent_on,
    s.closed_at,
    s.currency,
    COALESCE(s.invoiced_amount, s.quoted_amount) AS revenue,
    COALESCE(s.actual_cost, s.estimated_cost) AS cost,
    s.margin,
    COALESCE(pay.open_payments, 0::bigint) AS open_payments,
    COALESCE(pay.payments_to_approve, 0::bigint) AS payments_to_approve,
    pay.earliest_payment_deadline,
    COALESCE(docs.missing_documents, 0::bigint) AS missing_documents,
    s.created_at,
    s.last_activity_at
   FROM (SELECT * FROM public.shipments UNION ALL SELECT * FROM public.field_files()) s
     JOIN (SELECT * FROM public.customers UNION ALL SELECT * FROM public.field_customers()) cu ON cu.id = s.customer_id
     LEFT JOIN public.profiles o ON o.id = s.assigned_officer_id
     LEFT JOIN public.profiles na ON na.id = s.next_action_owner_id
     LEFT JOIN cont ON cont.shipment_id = s.id
     LEFT JOIN pay ON pay.shipment_id = s.id
     LEFT JOIN docs ON docs.shipment_id = s.id
  WHERE NOT s.archived;

create or replace view public.open_shipments_overview with (security_invoker = true) as
 WITH thresholds AS (
         SELECT COALESCE((public.setting('thresholds.free_time'::text) ->> 'amber_days'::text)::integer, 3) AS ft_amber,
            COALESCE((public.setting('thresholds.free_time'::text) ->> 'red_days'::text)::integer, 1) AS ft_red,
            COALESCE((public.setting('thresholds.payment_deadline'::text) ->> 'amber_hours'::text)::integer, 48) AS pay_amber,
            COALESCE((public.setting('thresholds.payment_deadline'::text) ->> 'red_hours'::text)::integer, 24) AS pay_red
        ), cont AS (
         SELECT containers.shipment_id,
            count(*) AS containers,
            count(*) FILTER (WHERE containers.gated_out_at IS NULL) AS containers_in_port,
            min(containers.free_time_end) FILTER (WHERE containers.gated_out_at IS NULL) AS earliest_free_time_end
           FROM public.containers
          WHERE NOT containers.archived
          GROUP BY containers.shipment_id
        ), pay AS (
         SELECT payment_requests.shipment_id,
            count(*) AS open_payment_requests,
            count(*) FILTER (WHERE payment_requests.priority = 'Critical'::public.priority) AS critical_payment_requests,
            min(payment_requests.deadline) AS earliest_payment_deadline,
            jsonb_agg(jsonb_build_object('id', payment_requests.id, 'payee', payment_requests.payee, 'payee_type', payment_requests.payee_type, 'amount', payment_requests.amount, 'currency', payment_requests.currency, 'deadline', payment_requests.deadline, 'priority', payment_requests.priority, 'status', payment_requests.status) ORDER BY payment_requests.deadline) AS payment_requests
           FROM public.payment_requests
          WHERE NOT payment_requests.archived AND (payment_requests.status = ANY (ARRAY['Draft'::public.payment_status, 'Submitted'::public.payment_status, 'Approved'::public.payment_status]))
          GROUP BY payment_requests.shipment_id
        ), pay_totals AS (
         SELECT x.shipment_id,
            jsonb_object_agg(x.currency, x.total) AS open_payment_amounts
           FROM ( SELECT payment_requests.shipment_id,
                    payment_requests.currency,
                    sum(payment_requests.amount) AS total
                   FROM public.payment_requests
                  WHERE NOT payment_requests.archived AND (payment_requests.status = ANY (ARRAY['Draft'::public.payment_status, 'Submitted'::public.payment_status, 'Approved'::public.payment_status]))
                  GROUP BY payment_requests.shipment_id, payment_requests.currency) x
          GROUP BY x.shipment_id
        )
 SELECT s.id,
    s.file_ref,
    s.service_type,
    s.mode,
    s.status,
    public.status_stage(s.status) AS stage,
    s.customer_id,
    cu.name AS customer_name,
    cu.risk_rating,
    s.bl_or_awb_no,
    s.declaration_no,
    s.vessel_or_flight,
    s.eta,
    s.ata,
    s.assigned_officer_id,
    o.full_name AS assigned_officer_name,
    s.desk_lead_id,
    dl.full_name AS desk_lead_name,
    s.next_action,
    s.next_action_owner_id,
    na.full_name AS next_action_owner_name,
    s.next_action_due,
    s.next_action_due < now() AS next_action_overdue,
    s.delay_reason,
    s.currency,
    s.quoted_amount,
    s.estimated_cost,
    s.actual_cost,
    s.invoiced_amount,
    s.margin,
    COALESCE(cont.containers, 0::bigint) AS containers,
    COALESCE(cont.containers_in_port, 0::bigint) AS containers_in_port,
    cont.earliest_free_time_end,
    cont.earliest_free_time_end - CURRENT_DATE AS free_days_left,
        CASE
            WHEN cont.earliest_free_time_end IS NULL THEN NULL::text
            WHEN (cont.earliest_free_time_end - CURRENT_DATE) <= t.ft_red THEN 'Red'::text
            WHEN (cont.earliest_free_time_end - CURRENT_DATE) <= t.ft_amber THEN 'Amber'::text
            ELSE 'Green'::text
        END AS free_time_rag,
    COALESCE(pay.open_payment_requests, 0::bigint) AS open_payment_requests,
    COALESCE(pay.critical_payment_requests, 0::bigint) AS critical_payment_requests,
    COALESCE(pt.open_payment_amounts, '{}'::jsonb) AS open_payment_amounts,
    pay.earliest_payment_deadline,
        CASE
            WHEN pay.earliest_payment_deadline IS NULL THEN NULL::text
            WHEN pay.earliest_payment_deadline <= (now() + make_interval(hours => t.pay_red)) THEN 'Red'::text
            WHEN pay.earliest_payment_deadline <= (now() + make_interval(hours => t.pay_amber)) THEN 'Amber'::text
            ELSE 'Green'::text
        END AS payment_rag,
    COALESCE(pay.payment_requests, '[]'::jsonb) AS payment_requests,
    s.created_at,
    s.updated_at
   FROM (SELECT * FROM public.shipments UNION ALL SELECT * FROM public.field_files()) s
     CROSS JOIN thresholds t
     JOIN (SELECT * FROM public.customers UNION ALL SELECT * FROM public.field_customers()) cu ON cu.id = s.customer_id
     LEFT JOIN public.profiles o ON o.id = s.assigned_officer_id
     LEFT JOIN public.profiles dl ON dl.id = s.desk_lead_id
     LEFT JOIN public.profiles na ON na.id = s.next_action_owner_id
     LEFT JOIN cont ON cont.shipment_id = s.id
     LEFT JOIN pay ON pay.shipment_id = s.id
     LEFT JOIN pay_totals pt ON pt.shipment_id = s.id
  WHERE NOT s.archived AND s.status <> 'Closed'::public.shipment_status;

create or replace view public.container_status with (security_invoker = true) as
 SELECT c.id,
    c.created_at,
    c.created_by,
    c.updated_at,
    c.updated_by,
    c.archived,
    c.shipment_id,
    c.container_no,
    c.size_type,
    c.seal_no,
    c.discharge_date,
    c.free_days,
    c.free_time_end,
    c.released_at,
    c.gated_out_at,
    c.empty_return_due,
    c.empty_returned_at,
    c.demurrage_days,
    c.detention_days,
    c.demurrage_cost,
    c.detention_cost,
    s.file_ref,
        CASE
            WHEN c.gated_out_at IS NULL AND c.free_time_end IS NOT NULL THEN c.free_time_end - CURRENT_DATE
            ELSE NULL::integer
        END AS free_days_left,
        CASE
            WHEN c.free_time_end IS NULL THEN NULL::integer
            ELSE GREATEST(0, COALESCE((c.gated_out_at AT TIME ZONE 'UTC'::text)::date, CURRENT_DATE) - c.free_time_end)
        END AS demurrage_days_to_date,
        CASE
            WHEN c.empty_return_due IS NULL OR c.gated_out_at IS NULL THEN NULL::integer
            ELSE GREATEST(0, COALESCE((c.empty_returned_at AT TIME ZONE 'UTC'::text)::date, CURRENT_DATE) - c.empty_return_due)
        END AS detention_days_to_date
   FROM public.containers c
     JOIN (SELECT * FROM public.shipments UNION ALL SELECT * FROM public.field_files()) s ON s.id = c.shipment_id
  WHERE NOT c.archived;

create or replace view public.warehouse_stock with (security_invoker = true) as
 SELECT m.customer_id,
    c.name AS customer_name,
    lower(m.item) AS item_key,
    min(m.item) AS item,
    m.unit,
    sum(
        CASE
            WHEN m.movement_type = 'Dispatch'::public.movement_type THEN - m.quantity
            ELSE m.quantity
        END) AS quantity,
    string_agg(DISTINCT m.location, ', '::text) AS locations,
    max(m.moved_at) AS last_moved_at
   FROM public.warehouse_movements m
     JOIN (SELECT * FROM public.customers UNION ALL SELECT * FROM public.field_customers()) c ON c.id = m.customer_id
  WHERE NOT m.archived
  GROUP BY m.customer_id, c.name, (lower(m.item)), m.unit;

-- ── Who reads and writes each table ───────────────────────────────────────
do $$
declare t text; a text;
begin
  -- The amounts: everyone who could read them before, but not a Field Clerk.
  foreach t in array array['shipments', 'customers', 'transport_jobs', 'cost_lines', 'invoices', 'payment_requests'] loop
    execute format('alter policy "Active staff read" on public.%I using ((select public.can_see_prices()))', t);
  end loop;
  -- Who adds and who edits.
  for t, a in select * from (values ('containers', 'field'), ('transport_jobs', 'field'), ('warehouse_movements', 'field'),
      ('cost_lines', 'costs'), ('payment_requests', 'payments'), ('customers', 'customers'), ('document_custody', 'papers')) v loop
    execute format('alter policy "Active staff add" on public.%I with check ((select public.can_work(%L)))', t, a);
    execute format('alter policy "Active staff edit" on public.%I using ((select public.can_work(%L))) with check ((select public.can_work(%L)))', t, a, a);
  end loop;
end $$;

alter policy "Active staff add" on public.shipments with check ((select public.can_work('open_file')));
alter policy "Active staff edit" on public.shipments using ((select public.can_work('file'))) with check ((select public.can_work('file')));
alter policy "Active staff add" on public.shipment_steps with check ((select public.can_work('file')));
alter policy "Active staff edit" on public.shipment_steps using ((select public.can_work('file'))) with check ((select public.can_work('file')));
alter policy "Active staff add" on public.milestones with check ((select public.can_work('open_file')));
alter policy "Active staff edit" on public.milestones using ((select public.can_work('open_file'))) with check ((select public.can_work('open_file')));
alter policy "Active staff add" on public.transport_jobs
  with check ((select public.can_work('field')) and ((select public.can_see_prices()) or rate is null));

-- Everyone who works on files may add a paper (their proof or photo). Changing one is for those who look after papers.
alter policy "Active staff read" on public.documents
  using ((select public.is_active_user()) and ((select public.can_see_prices()) or public.can_see_paper(id, doc_type::text, uploaded_by)));
alter policy "Active staff edit" on public.documents using ((select public.can_work('papers'))) with check ((select public.can_work('papers')));
alter policy "Active staff read documents" on storage.objects
  using (bucket_id = 'documents' and (select public.is_active_user())
         and ((select public.can_see_prices()) or owner_id = (select auth.uid())::text
              or exists (select 1 from public.documents d where d.file_path = name)));

-- A handover is confirmed by the person who receives it, whatever their role.
alter policy "Active staff add" on public.handovers with check ((select public.can_work('papers')));
alter policy "Active staff edit" on public.handovers
  using ((select public.can_work('papers')) or ((select public.can_write()) and to_user = (select public.current_profile_id())))
  with check ((select public.can_work('papers')) or ((select public.can_write()) and to_user = (select public.current_profile_id())));

-- Cash: a Field Clerk sees and asks for their own only. Anyone may retire the cash they were given.
alter policy "Active staff read" on public.cash_advances
  using ((select public.is_active_user()) and ((select public.can_see_prices()) or officer_id = (select public.current_profile_id())));
alter policy "Active staff add" on public.cash_advances
  with check ((select public.can_work('cash')) or ((select public.current_role_name())::text = 'Field Clerk' and officer_id = (select public.current_profile_id())));
alter policy "Active staff edit" on public.cash_advances
  using ((select public.can_work('cash')) or ((select public.can_write()) and officer_id = (select public.current_profile_id())))
  with check ((select public.can_work('cash')) or ((select public.can_write()) and officer_id = (select public.current_profile_id())));
alter policy "Active staff read" on public.cash_advance_receipts
  using ((select public.is_active_user()) and exists (select 1 from public.cash_advances a where a.id = cash_advance_id));
alter policy "Active staff add" on public.cash_advance_receipts
  with check ((select public.can_work('cash')) or ((select public.can_write()) and exists (select 1 from public.cash_advances a
                where a.id = cash_advance_id and a.officer_id = (select public.current_profile_id()))));
alter policy "Active staff edit" on public.cash_advance_receipts
  using ((select public.can_work('cash'))) with check ((select public.can_work('cash')));

-- The system writes the amount paid in the reason of two status changes. Those lines stay closed to a Field Clerk.
alter policy "Active staff read" on public.milestones
  using ((select public.is_active_user()) and ((select public.can_see_prices()) or note is null or note not like 'Payment to % recorded as paid: %'));

revoke execute on function public.can_work(text), public.can_see_prices(), public.can_see_paper(uuid, text, uuid), public.field_files(uuid),
  public.field_customers(uuid), public.field_trucks(uuid), public.field_truck_step(uuid, public.transport_status, timestamptz, uuid) from public, anon;
grant execute on function public.can_work(text), public.can_see_prices(), public.can_see_paper(uuid, text, uuid), public.field_files(uuid),
  public.field_customers(uuid), public.field_trucks(uuid), public.field_truck_step(uuid, public.transport_status, timestamptz, uuid) to authenticated, service_role;
revoke all on public.open_shipments_overview, public.shipment_facts, public.container_status, public.warehouse_stock from public, anon, authenticated, service_role;
grant select on public.open_shipments_overview, public.shipment_facts, public.container_status, public.warehouse_stock to authenticated, service_role;

-- ===== 20261229000500_rate_on_each_record.sql =====
-- Step 5: every record with a currency keeps its own exchange rate, in GHS for 1 unit.
-- The rate starts from Settings (fx_to_ghs) and may be typed on the record. A later change in Settings leaves old records alone.
-- Cost lines may now be in another currency than GHS.

alter table public.cost_lines add column currency char(3) not null default 'GHS';

-- 0 means "not given": the trigger below fills it in before the row is saved.
alter table public.shipments        add column fx_rate numeric(14,6) not null default 0;
alter table public.payment_requests add column fx_rate numeric(14,6) not null default 0;
alter table public.cost_lines       add column fx_rate numeric(14,6) not null default 0;
alter table public.invoices         add column fx_rate numeric(14,6) not null default 0;

create function private.rate_today(p_currency text)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when p_currency = 'GHS' then 1 else (public.setting('fx_to_ghs') ->> p_currency)::numeric end
$$;

-- What is already there gets today's rate. This is not a change made by anyone, so no other rule runs.
do $$
declare t text;
begin
  foreach t in array array['shipments', 'payment_requests', 'cost_lines', 'invoices'] loop
    execute format('alter table public.%I disable trigger user', t);
    execute format('update public.%I set fx_rate = coalesce(nullif(private.rate_today(currency), 0), 1)', t);
    execute format('alter table public.%I enable trigger user', t);
    execute format('alter table public.%I add constraint %I check (fx_rate > 0)', t, t || '_fx_rate_above_zero');
    execute format('comment on column public.%I.fx_rate is %L', t, 'GHS for 1 unit of currency, as agreed for this record');
  end loop;
end $$;

create function private.fill_rate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.currency = 'GHS' then new.fx_rate := 1; return new; end if;
  -- Another currency without another rate: the old rate was for the old currency.
  if coalesce(new.fx_rate, 0) = 0 or (tg_op = 'UPDATE' and new.currency <> old.currency and new.fx_rate = old.fx_rate) then
    new.fx_rate := private.rate_today(new.currency);
    if coalesce(new.fx_rate, 0) <= 0 then
      raise exception 'There is no exchange rate for %. Type one, or set it in Limits & thresholds', new.currency;
    end if;
  end if;
  return new;
end $$;
-- After the role limits (a0), before everything else.
create trigger a1_fill_rate before insert or update on public.shipments        for each row execute function private.fill_rate();
create trigger a1_fill_rate before insert or update on public.payment_requests for each row execute function private.fill_rate();
create trigger a1_fill_rate before insert or update on public.cost_lines       for each row execute function private.fill_rate();
create trigger a1_fill_rate before insert or update on public.invoices         for each row execute function private.fill_rate();

/* The approval limit is already checked at the rate in Settings. It must also hold at the rate on the request,
   so a low or a high typed rate never gets a payment past somebody's limit. */
create function private.payment_rate_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;                    -- system / service role
  if old.status <> 'Draft' and new.fx_rate is distinct from old.fx_rate then
    raise exception 'The exchange rate cannot change after a request is submitted. Reject it and raise a new one';
  end if;
  if new.status = 'Approved' and old.status is distinct from new.status then
    perform private.assert_within_limit('authority.payment_request', round(new.amount * new.fx_rate, 2), 'GHS');
  end if;
  return new;
end $$;
create trigger e_payment_rate before update on public.payment_requests for each row execute function private.payment_rate_rules();

-- The same view as before, with the rate of the file at the end.
create or replace view public.shipment_facts with (security_invoker = true) as
 WITH cont AS (
         SELECT c.shipment_id,
            count(*) AS containers,
            count(*) FILTER (WHERE c.gated_out_at IS NULL) AS containers_in_port,
            min(c.free_time_end) FILTER (WHERE c.gated_out_at IS NULL) AS earliest_free_time_end,
            sum(
                CASE
                    WHEN c.size_type ~~ '20%'::text THEN 1
                    WHEN c.size_type ~ '^4[05]'::text THEN 2
                    ELSE 1
                END) AS teu,
            array_agg(c.container_no ORDER BY c.container_no) AS container_nos
           FROM public.containers c
          WHERE NOT c.archived
          GROUP BY c.shipment_id
        ), pay AS (
         SELECT p.shipment_id,
            count(*) AS open_payments,
            count(*) FILTER (WHERE p.status = 'Submitted'::public.payment_status) AS payments_to_approve,
            min(p.deadline) AS earliest_payment_deadline
           FROM public.payment_requests p
          WHERE NOT p.archived AND (p.status = ANY (ARRAY['Draft'::public.payment_status, 'Submitted'::public.payment_status, 'Approved'::public.payment_status]))
          GROUP BY p.shipment_id
        ), docs AS (
         SELECT d.shipment_id,
            count(*) AS missing_documents
           FROM public.documents d
          WHERE NOT d.archived AND (d.status = ANY (ARRAY['Missing'::public.document_status, 'Rejected'::public.document_status]))
          GROUP BY d.shipment_id
        )
 SELECT s.id,
    s.file_ref,
    s.register_no,
    s.service_type,
    s.mode,
    s.regime,
    s.status,
    public.status_stage(s.status) AS stage,
    s.customer_id,
    cu.name AS customer_name,
    cu.risk_rating,
    COALESCE(s.free_days, cu.free_days) AS free_days,
    s.shipper,
    s.cargo_description,
    s.bl_or_awb_no,
    s.declaration_no,
    s.shipping_line_or_airline,
    s.vessel_or_flight,
    s.voyage,
    s.port_of_loading,
    s.port_of_discharge,
    s.etd,
    s.eta,
    s.ata,
    s.container_spec,
    GREATEST(COALESCE(cont.teu, 0::bigint)::numeric, COALESCE(s.teu, 0::numeric)) AS teu,
    COALESCE(cont.containers, 0::bigint) AS containers,
    COALESCE(cont.containers_in_port, 0::bigint) AS containers_in_port,
    cont.earliest_free_time_end,
    cont.container_nos,
    s.assigned_officer_id,
    o.full_name AS assigned_officer_name,
    s.desk_lead_id,
    s.next_step,
    s.next_action,
    s.next_action_due,
    s.next_action_owner_id,
    na.full_name AS next_action_owner_name,
    s.waiting_on,
    s.blocked_reason,
    s.blocked_at,
    s.delay_reason,
    s.pre_alert_on,
    s.opened_on,
    s.permit_agencies,
    s.permits_applied_on,
    s.permits_approved_on,
    s.permit_status,
    s.exemption_applied_on,
    s.exemption_approved_on,
    s.exemption_status,
    s.boe_submitted_on,
    s.boe_assessed_on,
    s.boe_status,
    s.duty_paid_on,
    s.line_requested_on,
    s.line_paid_on,
    s.trucks_requested_on,
    s.trucks_received_on,
    s.truck_delay_days,
    s.cleared_on,
    s.delivered_at,
    s.invoiced_at,
    s.invoice_sent_on,
    s.closed_at,
    s.currency,
    COALESCE(s.invoiced_amount, s.quoted_amount) AS revenue,
    COALESCE(s.actual_cost, s.estimated_cost) AS cost,
    s.margin,
    COALESCE(pay.open_payments, 0::bigint) AS open_payments,
    COALESCE(pay.payments_to_approve, 0::bigint) AS payments_to_approve,
    pay.earliest_payment_deadline,
    COALESCE(docs.missing_documents, 0::bigint) AS missing_documents,
    s.created_at,
    s.last_activity_at,
    s.fx_rate
   FROM (SELECT * FROM public.shipments UNION ALL SELECT * FROM public.field_files()) s
     JOIN (SELECT * FROM public.customers UNION ALL SELECT * FROM public.field_customers()) cu ON cu.id = s.customer_id
     LEFT JOIN public.profiles o ON o.id = s.assigned_officer_id
     LEFT JOIN public.profiles na ON na.id = s.next_action_owner_id
     LEFT JOIN cont ON cont.shipment_id = s.id
     LEFT JOIN pay ON pay.shipment_id = s.id
     LEFT JOIN docs ON docs.shipment_id = s.id
  WHERE NOT s.archived;

-- ===== 20261229000600_field_work.sql =====
-- Step 6: the phone screen of the Field Clerk.

/* The trucks of one file, or, without a file, every truck somebody still has to do something about:
   on its way, or delivered without a proof of delivery. Without the rate, and only for a Field Clerk, as before. */
create or replace function public.field_trucks(p_shipment_id uuid default null)
returns setof public.transport_jobs language sql stable security definer set search_path = '' as $$
  select (jsonb_populate_record(j, '{"rate":null}')).*
    from public.transport_jobs j
   where (select public.current_role_name()::text = 'Field Clerk')
     and (j.shipment_id = p_shipment_id
          or (p_shipment_id is null and not j.archived
              and (j.status in ('Planned', 'Dispatched', 'In transit') or (j.status = 'Delivered' and j.pod_doc_id is null))))
$$;

/* As before, and safe when two people press at the same time:
   a delivered truck does not go back on the road, and adding its photo later keeps the time it was delivered. */
create or replace function public.field_truck_step(p_id uuid, p_status public.transport_status, p_at timestamptz default null, p_pod_doc_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_at timestamptz := coalesce(p_at, now()); j public.transport_jobs;
begin
  if not public.can_work('field') then raise exception 'Your role cannot update trucks'; end if;
  select * into j from public.transport_jobs x where x.id = p_id and not x.archived for update;
  if not found then raise exception 'That truck is no longer on the file'; end if;
  if j.status = 'Delivered' and p_status <> 'Delivered' then raise exception 'This truck has already delivered'; end if;
  if p_pod_doc_id is not null and not exists (select 1 from public.documents d
       where d.id = p_pod_doc_id and d.shipment_id = j.shipment_id and not d.archived) then
    raise exception 'The proof of delivery must be a paper on this file';
  end if;
  update public.transport_jobs x set status = p_status,
         pickup_at = case when p_status in ('Dispatched', 'In transit') then v_at else x.pickup_at end,
         delivered_at = case when p_status = 'Delivered' then coalesce(p_at, x.delivered_at, now()) else x.delivered_at end,
         pod_doc_id = case when p_status = 'Delivered' then coalesce(p_pod_doc_id, x.pod_doc_id) else x.pod_doc_id end
   where x.id = p_id;
end $$;

-- Record what was applied, so the Supabase CLI knows later.
do $history$
begin
  create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
  insert into supabase_migrations.schema_migrations (version, name) values
    ('20261214000100', 'foundation'),
    ('20261214000200', 'tables'),
    ('20261214000300', 'triggers'),
    ('20261214000400', 'views'),
    ('20261214000500', 'security'),
    ('20261214000600', 'settings_seed'),
    ('20261223000100', 'authority_and_storage'),
    ('20261223000200', 'steps_and_automation'),
    ('20261224000100', 'stock_defaults_and_indexes'),
    ('20261229000100', 'money_rules'),
    ('20261229000200', 'responsible_and_proof'),
    ('20261229000300', 'fourteen_statuses'),
    ('20261229000400', 'five_roles'),
    ('20261229000500', 'rate_on_each_record'),
    ('20261229000600', 'field_work')
  on conflict do nothing;
end $history$;

commit;

select 'CONNEX database is ready' as result, count(*) as tables from pg_tables where schemaname = 'public';
