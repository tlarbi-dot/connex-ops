-- Commercial: quotations with our cost and profit, and the follow-up of each one.
-- Only the Managing Director and the people they choose (setting access.commercial) see any of it.
insert into public.settings (key, value, description)
values ('access.commercial', '{"people": []}', 'Who may open the Commercial pages, next to the Managing Director.')
on conflict (key) do nothing;

create function public.can_see_commercial()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(public.current_role_name()::text = 'Managing Director'
    or (public.can_see_prices() and exists (
      select 1 from public.settings s where s.key = 'access.commercial' and not s.archived
        and coalesce(s.value -> 'people', '[]') ? public.current_profile_id()::text)), false)
$$;
revoke execute on function public.can_see_commercial() from public, anon;
grant execute on function public.can_see_commercial() to authenticated;

create table public.quotations (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) on delete set null,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.profiles(id) on delete set null,
  archived      boolean not null default false,
  quote_no      text not null unique,               -- CNX-QT-2027-0001, given by the database
  revision      integer not null default 1,         -- goes up when a quotation that was sent is changed
  status        text not null default 'Draft' check (status in ('Draft', 'Sent', 'Accepted', 'Declined')),
  customer_id   uuid references public.customers(id) on delete restrict,   -- empty for a client who is new to us
  client        text not null check (btrim(client) <> ''),
  contact       text,
  email         text,
  phone         text,
  officer_id    uuid references public.profiles(id) on delete set null,
  requested_on  date not null default current_date,
  sent_on       date,
  valid_until   date,
  follow_up_on  date,
  decided_on    date,
  decided_note  text,
  service       text,
  route_from    text,
  route_to      text,
  cargo         text,
  volume        text,
  currency      char(3) not null default 'GHS' check (currency in ('GHS', 'USD', 'EUR', 'GBP')),
  fx_rate       numeric(14,6) not null default 0 check (fx_rate > 0),
  tax_pct       numeric(5,2) not null default 0 check (tax_pct between 0 and 100),
  -- [{d: what, unit, qty, price: for the client, cost: for us (empty = not known), cc: currency of the cost, cr: GHS for 1 of it, tx: taxed}]
  lines         jsonb not null default '[]',
  -- In the currency of the quotation, worked out by the trigger. price_total is before tax.
  price_total   numeric(14,2) not null default 0,
  tax_total     numeric(14,2) not null default 0,
  cost_total    numeric(14,2) not null default 0,
  terms         text,                               -- printed for the client
  notes         text                                -- for the team only, never printed
);
comment on table public.quotations is 'Quotations to clients, with our own cost. Commercial team only';
create index quotations_follow_idx on public.quotations (follow_up_on) where status = 'Sent' and not archived;
create index quotations_customer_idx on public.quotations (customer_id);
create index quotations_officer_idx on public.quotations (officer_id);
create index quotations_created_by_idx on public.quotations (created_by);
create index quotations_updated_by_idx on public.quotations (updated_by);

create table public.quotation_followups (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) on delete set null,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.profiles(id) on delete set null,
  archived      boolean not null default false,
  quotation_id  uuid not null references public.quotations(id) on delete restrict,
  done_on       date not null default current_date,
  how           text not null check (how in ('Phone call', 'Email', 'WhatsApp', 'Meeting', 'Other')),
  note          text not null check (btrim(note) <> ''),
  next_on       date
);
comment on table public.quotation_followups is 'Every contact with the client about a quotation';
create index quotation_followups_quotation_idx on public.quotation_followups (quotation_id);
create index quotation_followups_created_by_idx on public.quotation_followups (created_by);
create index quotation_followups_updated_by_idx on public.quotation_followups (updated_by);

create function private.quotation_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  l jsonb; v_price numeric; v_qty numeric; v_cost numeric; v_tax numeric := 0; v_base text; n integer;
  -- What the client has on paper. Only a draft may change it.
  paper constant text[] := array['customer_id','client','contact','email','phone','valid_until','service','route_from','route_to','cargo','volume','currency','fx_rate','tax_pct','lines','terms','requested_on'];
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

-- A contact moves the next follow-up of its quotation. Taken from the newest contact that is left.
create function private.followup_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare q public.quotations;
begin
  select * into q from public.quotations where id = new.quotation_id for update;
  if q.status <> 'Sent' or q.archived then raise exception 'Only a quotation that is waiting for an answer can be followed up'; end if;
  if new.done_on > current_date then raise exception 'This date cannot be in the future'; end if;
  if new.done_on < q.sent_on then raise exception 'A follow-up cannot be before the quotation was sent'; end if;
  if new.next_on < new.done_on then raise exception 'The next follow-up must be after this one'; end if;
  update public.quotations set follow_up_on = new.next_on where id = q.id;
  return new;
end $$;
revoke execute on function private.quotation_rules(), private.followup_rules() from public, anon, authenticated;

create trigger a_set_row_meta before insert or update on public.quotations for each row execute function private.set_row_meta();
create trigger b_quotation_rules before insert or update on public.quotations for each row execute function private.quotation_rules();
create trigger z_write_audit after insert or update or delete on public.quotations for each row execute function private.write_audit();
create trigger a_set_row_meta before insert or update on public.quotation_followups for each row execute function private.set_row_meta();
create trigger b_followup_rules before insert on public.quotation_followups for each row execute function private.followup_rules();
create trigger z_write_audit after insert or update or delete on public.quotation_followups for each row execute function private.write_audit();

alter table public.quotations enable row level security;
alter table public.quotation_followups enable row level security;
create policy "Commercial reads" on public.quotations for select to authenticated using ((select public.can_see_commercial()));
create policy "Commercial adds" on public.quotations for insert to authenticated with check ((select public.can_see_commercial()) and (select public.can_write()));
create policy "Commercial changes" on public.quotations for update to authenticated
  using ((select public.can_see_commercial()) and (select public.can_write())) with check ((select public.can_see_commercial()) and (select public.can_write()));
create policy "Commercial reads" on public.quotation_followups for select to authenticated using ((select public.can_see_commercial()));
create policy "Commercial adds" on public.quotation_followups for insert to authenticated with check ((select public.can_see_commercial()) and (select public.can_write()) and not archived);
-- Nothing is deleted, and a contact that was written down stays as it is.
revoke all on public.quotations, public.quotation_followups from public, anon, authenticated;
grant select, insert, update on public.quotations to authenticated;
grant select, insert on public.quotation_followups to authenticated;
grant all on public.quotations, public.quotation_followups to service_role;

-- The audit log keeps a copy, so there too only the same people may read it.
alter policy "Managers read" on public.audit_log
  using ((select public.is_manager()) and (table_name <> 'management_reports' or (select public.can_see_monthly()))
    and (table_name <> 'customer_receipts' or (select public.is_managing_director()))
    and (table_name not in ('quotations', 'quotation_followups') or (select public.can_see_commercial())));
