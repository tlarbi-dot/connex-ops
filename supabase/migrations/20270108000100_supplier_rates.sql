-- Rates that other people and companies give us (an agent in China, a local haulier), next to the quotation they are for.
-- We review a rate, add our own part and put it on the quotation. Only the commercial team sees who gave it and what they charge.
create table public.rate_suppliers (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) on delete set null,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.profiles(id) on delete set null,
  archived      boolean not null default false,
  name          text not null check (btrim(name) <> ''),
  kind          text not null default 'Company' check (kind in ('Company', 'Individual')),
  country       text,
  contact       text,
  email         text,
  phone         text,
  notes         text
);
comment on table public.rate_suppliers is 'Who gives us rates, local and abroad. Commercial team only';
create unique index rate_suppliers_name_key on public.rate_suppliers (lower(btrim(name))) where not archived;
create index rate_suppliers_created_by_idx on public.rate_suppliers (created_by);
create index rate_suppliers_updated_by_idx on public.rate_suppliers (updated_by);

create table public.supplier_rates (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) on delete set null,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.profiles(id) on delete set null,
  archived      boolean not null default false,
  quotation_id  uuid not null references public.quotations(id) on delete restrict,
  supplier_id   uuid not null references public.rate_suppliers(id) on delete restrict,
  status        text not null default 'Waiting' check (status in ('Waiting', 'Received', 'No rate')),
  asked_on      date not null default current_date,
  received_on   date,                               -- the day of their answer
  valid_until   date,
  incoterm      text check (incoterm in ('EXW', 'FCA', 'FAS', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP')),
  transit       text,
  currency      char(3) not null default 'USD' check (currency in ('GHS', 'USD', 'EUR', 'GBP')),
  -- [{d: what, unit, qty, cost: what they charge for each}]
  lines         jsonb not null default '[]',
  total         numeric(14,2) not null default 0,   -- in the currency of the rate, worked out by the trigger
  notes         text
);
comment on table public.supplier_rates is 'What a supplier charges for the job of one quotation. Commercial team only';
create index supplier_rates_quotation_idx on public.supplier_rates (quotation_id);
create index supplier_rates_supplier_idx on public.supplier_rates (supplier_id);
create index supplier_rates_created_by_idx on public.supplier_rates (created_by);
create index supplier_rates_updated_by_idx on public.supplier_rates (updated_by);

create function private.supplier_rate_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare l jsonb; v_qty numeric; v_cost numeric;
begin
  if tg_op = 'UPDATE' then
    new.quotation_id := old.quotation_id;
  elsif exists (select 1 from public.quotations q where q.id = new.quotation_id and q.archived) then
    raise exception 'This quotation is archived';
  end if;
  new.total := 0;
  if new.status = 'Waiting' then new.received_on := null; else new.received_on := coalesce(new.received_on, current_date); end if;
  if new.status <> 'Received' then
    new.lines := '[]'; new.valid_until := null;
  else
    if jsonb_typeof(new.lines) <> 'array' or jsonb_array_length(new.lines) not between 1 and 40 then raise exception 'Write down what the supplier charges: 1 to 40 lines'; end if;
    for l in select * from jsonb_array_elements(new.lines) loop
      v_qty := (l ->> 'qty')::numeric; v_cost := (l ->> 'cost')::numeric;
      if coalesce(btrim(l ->> 'd'), '') = '' then raise exception 'Every line needs a description'; end if;
      if coalesce(v_qty, 0) <= 0 or v_cost is null or v_cost < 0 then raise exception 'Check the numbers on the line “%”', left(l ->> 'd', 60); end if;
      new.total := new.total + round(v_qty * v_cost, 2);
    end loop;
  end if;
  if new.asked_on > current_date or new.received_on > current_date then raise exception 'This date cannot be in the future'; end if;
  if new.received_on < new.asked_on then raise exception 'The rate cannot come before you asked for it'; end if;
  return new;
end $$;
revoke execute on function private.supplier_rate_rules() from public, anon, authenticated;

create trigger a_set_row_meta before insert or update on public.rate_suppliers for each row execute function private.set_row_meta();
create trigger z_write_audit after insert or update or delete on public.rate_suppliers for each row execute function private.write_audit();
create trigger a_set_row_meta before insert or update on public.supplier_rates for each row execute function private.set_row_meta();
create trigger b_supplier_rate_rules before insert or update on public.supplier_rates for each row execute function private.supplier_rate_rules();
create trigger z_write_audit after insert or update or delete on public.supplier_rates for each row execute function private.write_audit();

alter table public.rate_suppliers enable row level security;
alter table public.supplier_rates enable row level security;
create policy "Commercial reads" on public.rate_suppliers for select to authenticated using ((select public.can_see_commercial()));
create policy "Commercial adds" on public.rate_suppliers for insert to authenticated with check ((select public.can_see_commercial()) and (select public.can_write()));
create policy "Commercial changes" on public.rate_suppliers for update to authenticated
  using ((select public.can_see_commercial()) and (select public.can_write())) with check ((select public.can_see_commercial()) and (select public.can_write()));
create policy "Commercial reads" on public.supplier_rates for select to authenticated using ((select public.can_see_commercial()));
create policy "Commercial adds" on public.supplier_rates for insert to authenticated with check ((select public.can_see_commercial()) and (select public.can_write()));
create policy "Commercial changes" on public.supplier_rates for update to authenticated
  using ((select public.can_see_commercial()) and (select public.can_write())) with check ((select public.can_see_commercial()) and (select public.can_write()));
-- Nothing is deleted.
revoke all on public.rate_suppliers, public.supplier_rates from public, anon, authenticated;
grant select, insert, update on public.rate_suppliers, public.supplier_rates to authenticated;
grant all on public.rate_suppliers, public.supplier_rates to service_role;

alter policy "Managers read" on public.audit_log
  using ((select public.is_manager()) and (table_name <> 'management_reports' or (select public.can_see_monthly()))
    and (table_name <> 'customer_receipts' or (select public.is_managing_director()))
    and (table_name not in ('quotations', 'quotation_followups', 'rate_suppliers', 'supplier_rates') or (select public.can_see_commercial())));

-- The Incoterm of the job is on the paper of the client. A line may also hold s (who gave the rate) and r (the supplier_rates row).
alter table public.quotations add column incoterm text check (incoterm in ('EXW', 'FCA', 'FAS', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP'));
-- As before, with the Incoterm among what only a draft may change.
create or replace function private.quotation_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  l jsonb; v_price numeric; v_qty numeric; v_cost numeric; v_tax numeric := 0; v_base text; n integer;
  -- What the client has on paper. Only a draft may change it.
  paper constant text[] := array['customer_id','client','contact','email','phone','valid_until','service','route_from','route_to','cargo','volume','incoterm','currency','fx_rate','tax_pct','lines','terms','requested_on'];
begin
  if tg_op = 'INSERT' then
    -- One at a time, so that two quotations never get the same number.
    perform pg_advisory_xact_lock(hashtext('quotations.quote_no'));
    v_base := 'CNX-QT-' || to_char(current_date, 'YYYY') || '-';
    select coalesce(max(substring(q.quote_no from '\d+$')::integer), 0) + 1 into n from public.quotations q where q.quote_no like v_base || '%';
    new.quote_no := v_base || lpad(n::text, 4, '0');
    new.status := 'Draft'; new.revision := 1; new.sent_on := null; new.follow_up_on := null; new.decided_on := null; new.decided_note := null;
  else
    new.quote_no := old.quote_no; new.revision := old.revision;
    if new.status <> old.status and (old.status, new.status) not in
      (('Draft', 'Sent'), ('Draft', 'Declined'), ('Sent', 'Accepted'), ('Sent', 'Declined'), ('Sent', 'Draft'), ('Accepted', 'Sent'), ('Declined', 'Sent'), ('Declined', 'Draft')) then
      raise exception 'This quotation is %. Load the page again to see it', lower(old.status);
    end if;
    if old.status <> 'Draft' and exists (select 1 from unnest(paper) k where to_jsonb(new) -> k is distinct from to_jsonb(old) -> k) then
      raise exception 'This quotation was sent. Press “Change the quotation” first';
    end if;
  end if;

  if jsonb_typeof(new.lines) <> 'array' or jsonb_array_length(new.lines) > 40 then raise exception 'A quotation has up to 40 lines'; end if;
  if new.currency = 'GHS' then new.fx_rate := 1; elsif coalesce(new.fx_rate, 0) <= 0 then new.fx_rate := private.rate_today(new.currency); end if;
  new.price_total := 0; new.cost_total := 0;
  for l in select * from jsonb_array_elements(new.lines) loop
    v_qty := (l ->> 'qty')::numeric; v_price := (l ->> 'price')::numeric; v_cost := (l ->> 'cost')::numeric;
    if coalesce(btrim(l ->> 'd'), '') = '' then raise exception 'Every line needs a description'; end if;
    if coalesce(v_qty, 0) <= 0 or v_price is null or v_price < 0 or v_cost < 0 then raise exception 'Check the numbers on the line “%”', left(l ->> 'd', 60); end if;
    if coalesce(l ->> 'cc', '') not in ('GHS', 'USD', 'EUR', 'GBP') or coalesce((l ->> 'cr')::numeric, 0) <= 0 then raise exception 'Check the currency on the line “%”', left(l ->> 'd', 60); end if;
    new.price_total := new.price_total + round(v_qty * v_price, 2);
    if coalesce((l ->> 'tx')::boolean, true) then v_tax := v_tax + round(v_qty * v_price, 2); end if;
    new.cost_total := new.cost_total + round(v_qty * coalesce(v_cost, 0) * case when l ->> 'cc' = new.currency then 1 else (l ->> 'cr')::numeric / new.fx_rate end, 2);
  end loop;
  new.tax_total := round(v_tax * new.tax_pct / 100, 2);

  if tg_op = 'UPDATE' and new.status <> old.status then
    if new.status = 'Sent' and old.status = 'Draft' then
      if new.price_total <= 0 then raise exception 'Add at least one line with a price before you send it'; end if;
      new.sent_on := coalesce(new.sent_on, current_date);
      if new.valid_until is null then raise exception 'Fill in until when the quotation is valid'; end if;
      if new.valid_until < new.sent_on then raise exception 'The quotation would be out of date on the day it is sent. Change “Valid until” first'; end if;
      new.follow_up_on := coalesce(new.follow_up_on, new.sent_on + 3);
    elsif new.status = 'Sent' then
      if old.sent_on is null then raise exception 'This quotation was never sent'; end if;
      new.sent_on := old.sent_on; new.decided_on := null; new.decided_note := null; new.follow_up_on := coalesce(new.follow_up_on, current_date);
    elsif new.status = 'Draft' then
      if old.sent_on is not null then new.revision := old.revision + 1; end if;
      new.sent_on := null; new.follow_up_on := null; new.decided_on := null; new.decided_note := null;
    else
      new.decided_on := coalesce(new.decided_on, current_date); new.follow_up_on := null;
      if new.status = 'Declined' and coalesce(btrim(new.decided_note), '') = '' then raise exception 'Say why it was declined'; end if;
    end if;
  elsif tg_op = 'UPDATE' then
    if new.status <> 'Sent' then new.follow_up_on := null; end if;
    if new.status = 'Draft' then new.sent_on := null; end if;
    if new.status in ('Draft', 'Sent') then new.decided_on := null; new.decided_note := null; end if;
  end if;
  if new.requested_on > current_date then raise exception 'The day of the request cannot be in the future'; end if;
  if new.sent_on > current_date or new.decided_on > current_date then raise exception 'This date cannot be in the future'; end if;
  if new.sent_on < new.requested_on then raise exception 'It cannot be sent before it was requested'; end if;
  if new.decided_on < coalesce(new.sent_on, new.requested_on) then raise exception 'The answer cannot come before the quotation'; end if;
  return new;
end $$;
