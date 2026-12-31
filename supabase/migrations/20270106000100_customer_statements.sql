-- Customer statements (SOA): what customers paid on files that have no invoice in the app, such as the files of the register.
-- A payment on an invoice stays on the invoice (invoices.amount_paid). Only the Managing Director reads and records these.
create table public.customer_receipts (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  received_on date not null default current_date,
  -- Always in the currency of the file, at the rate of the file: filled in by the trigger
  currency    char(3) not null default 'GHS',
  fx_rate     numeric not null default 1 check (fx_rate > 0),
  amount      numeric(14,2) not null check (amount > 0),
  reference   text
);
comment on table public.customer_receipts is 'Money received from customers on files without an invoice in the app';
create index customer_receipts_shipment_idx on public.customer_receipts (shipment_id) where not archived;
create index customer_receipts_created_by_idx on public.customer_receipts (created_by);
create index customer_receipts_updated_by_idx on public.customer_receipts (updated_by);

-- Never more than the file is worth, also when the button is pressed twice.
create function private.receipt_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare f public.shipments; v_paid numeric;
begin
  select * into f from public.shipments where id = new.shipment_id for update;
  if f.archived or f.status not in ('Invoiced', 'Closed') then raise exception 'Only an invoiced or closed file can be marked as paid'; end if;
  if exists (select 1 from public.invoices i where i.shipment_id = f.id and not i.archived and i.status <> 'Draft') then
    raise exception 'File % has an invoice. Record the payment on the invoice', f.file_ref;
  end if;
  if new.received_on > current_date then raise exception 'The payment date cannot be in the future'; end if;
  new.currency := f.currency; new.fx_rate := f.fx_rate;
  select coalesce(sum(amount), 0) into v_paid from public.customer_receipts where shipment_id = f.id and not archived;
  if v_paid + new.amount > coalesce(f.invoiced_amount, f.quoted_amount, 0) then
    raise exception 'That is more than the customer still owes on file %', f.file_ref;
  end if;
  return new;
end $$;
revoke execute on function private.receipt_rules() from public, anon, authenticated;

alter table public.customer_receipts enable row level security;
create policy "Managing Director reads" on public.customer_receipts for select to authenticated using ((select public.is_managing_director()));
create policy "Managing Director adds" on public.customer_receipts for insert to authenticated with check ((select public.is_managing_director()) and not archived);
-- A wrong payment is taken back (archived), not rewritten, and does not come back.
create policy "Managing Director takes back" on public.customer_receipts for update to authenticated
  using ((select public.is_managing_director()) and not archived) with check ((select public.is_managing_director()));
revoke all on public.customer_receipts from public, anon, authenticated;
grant select, insert on public.customer_receipts to authenticated;
grant update (archived) on public.customer_receipts to authenticated;
grant all on public.customer_receipts to service_role;

create trigger a_set_row_meta before insert or update on public.customer_receipts for each row execute function private.set_row_meta();
create trigger b_receipt_rules before insert on public.customer_receipts for each row execute function private.receipt_rules();
create trigger z_write_audit after insert or update or delete on public.customer_receipts for each row execute function private.write_audit();

-- The audit log keeps a copy, so there too only the Managing Director may read it.
alter policy "Managers read" on public.audit_log
  using ((select public.is_manager()) and (table_name <> 'management_reports' or (select public.can_see_monthly()))
    and (table_name <> 'customer_receipts' or (select public.is_managing_director())));
