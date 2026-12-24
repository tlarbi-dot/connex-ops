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
