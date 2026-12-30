-- Discounts, write-offs and extra credit now follow the limits in Limits & thresholds.
-- Within the limit a change is saved as before. Above it the old value stays and a request waits for somebody with a higher limit.
-- What is already in the system is left as it is: only new changes are checked.

-- ── What waits for approval ───────────────────────────────────────────────
create table public.limit_requests (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  kind        text not null check (kind in ('Quote', 'Invoice', 'Write-off', 'Credit terms', 'Due date')),
  status      text not null default 'Waiting' check (status in ('Waiting', 'Approved', 'Rejected', 'Withdrawn', 'Replaced')),
  -- Checked at the end of the save: the request is written just before the record it is about.
  customer_id  uuid references public.customers(id) on delete restrict deferrable initially deferred,
  shipment_id  uuid references public.shipments(id) on delete restrict deferrable initially deferred,
  invoice_id   uuid references public.invoices(id) on delete restrict deferrable initially deferred,
  cost_line_id uuid references public.cost_lines(id) on delete restrict deferrable initially deferred,
  measure     numeric(14,2) not null,
  old_value   jsonb not null default '{}',
  new_value   jsonb not null default '{}',
  requested_by uuid references public.profiles(id) on delete set null,
  decided_by   uuid references public.profiles(id) on delete set null,
  decided_at   timestamptz,
  reason       text,
  constraint limit_requests_not_own check (status not in ('Approved', 'Rejected') or decided_by is distinct from requested_by),
  constraint limit_requests_reject_reason check (status <> 'Rejected' or nullif(trim(reason), '') is not null)
);
comment on table public.limit_requests is 'Discounts, write-offs and credit above the limit of the person who entered them';
comment on column public.limit_requests.measure is 'Percent for Quote and Invoice, GHS for Write-off, days for Credit terms and Due date';
create index limit_requests_waiting_idx on public.limit_requests (created_at) where status = 'Waiting';
create index limit_requests_shipment_idx on public.limit_requests (shipment_id);
create index limit_requests_customer_idx on public.limit_requests (customer_id);
create index limit_requests_invoice_idx on public.limit_requests (invoice_id);
create index limit_requests_cost_idx on public.limit_requests (cost_line_id);
create trigger a_set_row_meta before insert or update on public.limit_requests for each row execute function private.set_row_meta();
create trigger z_write_audit after insert or update or delete on public.limit_requests for each row execute function private.write_audit();

-- Everyone who sees prices reads them. Nobody writes them directly: the rules below do.
alter table public.limit_requests enable row level security;
create policy "Active staff read" on public.limit_requests for select to authenticated using ((select public.can_see_prices()));
revoke all on public.limit_requests from public, anon, authenticated;
grant select on public.limit_requests to authenticated;
grant all on public.limit_requests to service_role;

-- Whose limit covers a quote that was typed by hand. Empty for the price list and for quotes from before this rule.
alter table public.shipments add column quote_by uuid references public.profiles(id) on delete set null;
create index shipments_quote_by_idx on public.shipments (quote_by);
-- The credit days that extra days are counted from, so that several small steps do not pass the limit.
alter table public.customers add column credit_agreed_days integer not null default 0;
alter table public.customers disable trigger user;
update public.customers set credit_agreed_days = credit_terms_days;
alter table public.customers enable trigger user;

create or replace function public.field_customers(p_id uuid default null)
returns setof public.customers language sql stable security definer rows 1 set search_path = '' as $$
  select (jsonb_populate_record(c, '{"rate_card":{},"credit_terms_days":0,"credit_agreed_days":0,"notes":null}')).*
    from public.customers c
   where (select public.current_role_name()::text = 'Field Clerk') and (p_id is null or c.id = p_id)
$$;

-- ── Helpers ───────────────────────────────────────────────────────────────
-- An approval, or the system itself, is not stopped by the limits.
create function private.limit_off()
returns boolean language sql stable set search_path = '' as $$
  select (select auth.uid()) is null or coalesce(current_setting('connex.limit_ok', true), '') = 'on'
$$;

create function private.limit_setting(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case when p_kind in ('Quote', 'Invoice') then 'authority.quote_discount'
              when p_kind = 'Write-off' then 'authority.cost_write_off' else 'authority.credit_extension' end
$$;

-- Is this more than the person may decide? No number in Settings means 0; "No limit" is stored as null.
create function private.above_limit(p_kind text, p_measure numeric, p_person uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_limits jsonb := public.setting(private.limit_setting(p_kind)) -> 'limits';
begin
  if p_measure <= 0 then return false; end if;
  select p.role::text into v_role from public.profiles p where p.id = p_person;
  if v_role is null or v_role in ('Support Team Leader', 'Documentation Officer', 'Customer Service Officer', 'Field Clerk', 'Invoicing Officer') then return true; end if;
  if v_limits ? v_role and v_limits -> v_role = 'null'::jsonb then return false; end if;
  return p_measure > coalesce((v_limits ->> v_role)::numeric, 0);
end $$;

-- A newer entry takes the place of the request that was waiting for the same thing.
create function private.drop_requests(p_kinds text[], p_shipment uuid, p_customer uuid, p_invoice uuid, p_cost uuid, p_status text default 'Replaced')
returns void language sql security definer set search_path = '' as $$
  update public.limit_requests r set status = p_status, decided_at = now()
   where r.status = 'Waiting' and r.kind = any (p_kinds)
     and (p_shipment is null or r.shipment_id = p_shipment) and (p_customer is null or r.customer_id = p_customer)
     and (p_invoice is null or r.invoice_id = p_invoice) and (p_cost is null or r.cost_line_id = p_cost)
$$;

create function private.ask_limit(p_kind text, p_measure numeric, p_by uuid, p_customer uuid, p_shipment uuid, p_invoice uuid, p_cost uuid, p_old jsonb, p_new jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.limit_requests (kind, measure, requested_by, customer_id, shipment_id, invoice_id, cost_line_id, old_value, new_value)
  values (p_kind, p_measure, p_by, p_customer, p_shipment, p_invoice, p_cost, p_old, p_new)
$$;

-- A typed exchange rate must not make a discount look smaller, so the rate in Settings counts as well.
create function private.low_rate(p_currency text, p_rate numeric)
returns numeric language sql stable security definer set search_path = '' as $$
  select least(p_rate, coalesce(nullif(private.rate_today(p_currency), 0), p_rate))
$$;
create function private.high_rate(p_currency text, p_rate numeric)
returns numeric language sql stable security definer set search_path = '' as $$
  select greatest(p_rate, coalesce(private.rate_today(p_currency), p_rate))
$$;

-- ── The price list, worked out in one place ───────────────────────────────
create function private.card_price(s public.shipments, out revenue numeric, out cost numeric, out currency text)
language plpgsql stable security definer set search_path = '' as $$
declare
  card jsonb; r jsonb; e jsonb; tier jsonb;
  n20 int; n40 int; nx int; n int; p20 numeric; p40 numeric; v_rev numeric; v_cost numeric;
begin
  select c.rate_card into card from public.customers c where c.id = s.customer_id;
  if coalesce(card, '{}') = '{}' then return; end if;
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
  revenue := round(v_rev, 2); cost := round(v_cost, 2); currency := coalesce(card ->> 'currency', 'USD');
end $$;

create or replace function private.price_from_card(p_shipment uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.shipments; v record;
begin
  select * into s from public.shipments x where x.id = p_shipment;
  if s.price_manual or s.invoiced_amount is not null then return; end if;
  select * into v from private.card_price(s);
  if v.revenue is null then return; end if;
  perform set_config('connex.auto_price', 'on', true);
  update public.shipments x set
    currency = v.currency,
    quoted_amount = v.revenue,
    estimated_cost = case when exists (select 1 from public.cost_lines l where l.shipment_id = s.id and not l.archived)
                          then x.estimated_cost else v.cost end
   where x.id = s.id;
  perform set_config('connex.auto_price', 'off', true);
end $$;

-- How many percent the quote of a file is below the price list. Null when there is nothing to compare with.
create function private.quote_discount(s public.shipments)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare v record; v_rate numeric; v_list numeric;
begin
  if s.quoted_amount is null then return null; end if;
  select * into v from private.card_price(s);
  if coalesce(v.revenue, 0) <= 0 then return null; end if;
  if v.currency = s.currency then v_list := v.revenue;
  else
    v_rate := private.rate_today(v.currency);
    if coalesce(v_rate, 0) <= 0 then return null; end if;
    v_list := v.revenue * v_rate / private.low_rate(s.currency, s.fx_rate);
  end if;
  return round((1 - s.quoted_amount / v_list) * 100, 2);
end $$;

-- A draft invoice does not count. Files from the register have an invoiced amount and no invoice.
create function private.is_invoiced(s public.shipments)
returns boolean language sql stable security definer set search_path = '' as $$
  select s.status in ('Invoiced', 'Closed')
      or exists (select 1 from public.invoices i where i.shipment_id = s.id and not i.archived and i.status <> 'Draft')
      or (s.invoiced_amount is not null and not exists (select 1 from public.invoices i where i.shipment_id = s.id and not i.archived))
$$;

-- ── 1. Quotes ─────────────────────────────────────────────────────────────
create function private.limit_quote()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.current_profile_id();
  v_new boolean := tg_op = 'INSERT';
  v_typed boolean; v_moved boolean; v_who uuid; v_pct numeric;
  v_old jsonb := '{}';
begin
  if private.limit_off() then return new; end if;
  -- Only this rule decides whose limit covers a quote.
  if v_new then new.quote_by := null; else new.quote_by := old.quote_by; end if;
  if not v_new and new.archived and not old.archived then
    perform private.drop_requests('{Quote,Invoice,Write-off,Due date}', new.id, null, null, null);
  end if;
  if coalesce(current_setting('connex.auto_price', true), '') = 'on' then new.quote_by := null; return new; end if;
  if v_new and new.register_no is not null and public.is_manager() then return new; end if;          -- the Excel register

  if v_new then
    v_typed := new.quoted_amount is not null; v_moved := false;
  else
    v_typed := (new.quoted_amount, new.currency, new.fx_rate) is distinct from (old.quoted_amount, old.currency, old.fx_rate);
    v_moved := (new.customer_id, new.container_spec) is distinct from (old.customer_id, old.container_spec)
               and new.invoiced_amount is null and new.status not in ('Invoiced', 'Closed');
    v_old := jsonb_build_object('quoted_amount', old.quoted_amount, 'currency', old.currency, 'fx_rate', old.fx_rate);
  end if;
  if not v_typed and not v_moved then return new; end if;
  if v_typed and not v_new then perform private.drop_requests('{Quote}', new.id, null, null, null); end if;
  if new.quoted_amount is null then new.quote_by := null; return new; end if;                        -- back to the price list

  v_pct := private.quote_discount(new);
  if v_typed and coalesce(v_pct, 0) <= 0 then new.quote_by := me; return new; end if;
  -- A higher quote than the one already agreed.
  if v_typed and not v_new and not v_moved and new.currency = old.currency and new.quoted_amount >= old.quoted_amount
     and (old.price_manual or new.quoted_amount = old.quoted_amount) then return new; end if;
  v_who := case when v_typed then me else new.quote_by end;
  if v_who is null or v_pct is null then return new; end if;
  if not private.above_limit('Quote', v_pct, v_who) then
    if v_typed then new.quote_by := me; end if;
    return new;
  end if;

  if private.is_invoiced(new) then
    raise exception 'This quote is % percent below the price list, which is above your limit, and the file is already invoiced', v_pct;
  end if;
  perform private.ask_limit('Quote', v_pct, v_who, new.customer_id, new.id, null, null, v_old,
    jsonb_build_object('quoted_amount', new.quoted_amount, 'currency', new.currency, 'fx_rate', new.fx_rate));
  if v_new or v_moved then
    new.quoted_amount := null; new.quote_by := null;                                                 -- the price list fills it in
  else
    new.quoted_amount := old.quoted_amount; new.currency := old.currency; new.fx_rate := old.fx_rate;
  end if;
  return new;
end $$;
create trigger a2_limit_quote before insert or update on public.shipments for each row execute function private.limit_quote();

-- More containers make the list price higher, so a typed quote may now be a larger discount.
create function private.limit_quote_containers()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.shipments; v_pct numeric;
begin
  if private.limit_off() then return null; end if;
  select * into s from public.shipments x where x.id = new.shipment_id;
  if s.quote_by is null or not s.price_manual or s.quoted_amount is null or s.invoiced_amount is not null or s.status in ('Invoiced', 'Closed') then return null; end if;
  v_pct := private.quote_discount(s);
  if v_pct is null or not private.above_limit('Quote', v_pct, s.quote_by) then return null; end if;
  update public.shipments x set quoted_amount = null where x.id = s.id;                              -- the price list fills it in
  perform private.ask_limit('Quote', v_pct, s.quote_by, s.customer_id, s.id, null, null, '{}',
    jsonb_build_object('quoted_amount', s.quoted_amount, 'currency', s.currency, 'fx_rate', s.fx_rate));
  return null;
end $$;
create trigger o_limit_quote after insert or update on public.containers for each row execute function private.limit_quote_containers();

-- ── 2. Invoices: below the quote, or due later than the customer's terms ──
create function private.invoice_discount(i public.invoices)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare s public.shipments; v_total numeric;
begin
  select * into s from public.shipments x where x.id = i.shipment_id;
  if coalesce(s.quoted_amount, 0) <= 0 then return null; end if;
  select coalesce(sum(case when o.currency = s.currency then o.amount else o.amount * o.fx_rate / s.fx_rate end), 0) into v_total
    from public.invoices o where o.shipment_id = i.shipment_id and o.id <> i.id and not o.archived and o.status <> 'Draft';
  v_total := v_total + case when i.currency = s.currency then i.amount else i.amount * private.low_rate(i.currency, i.fx_rate) / s.fx_rate end;
  return round((1 - v_total / s.quoted_amount) * 100, 2);
end $$;

create function private.invoice_extra_days(i public.invoices)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(i.due_date - least(i.invoice_date, current_date), 0) - c.credit_terms_days
    from public.shipments s join public.customers c on c.id = s.customer_id where s.id = i.shipment_id
$$;

create function private.limit_invoice()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.current_profile_id();
  v_issue boolean; v_lower boolean := false; v_later boolean := false;
  v_pct numeric; v_days integer; v_customer uuid; v_old jsonb := '{}'; v_seen public.invoices;
begin
  if private.limit_off() then return new; end if;
  if tg_op = 'UPDATE' then
    if new.archived and not old.archived then perform private.drop_requests('{Invoice,Due date}', null, null, new.id, null); return new; end if;
    if (new.status, new.amount, new.currency, new.fx_rate, new.due_date, new.invoice_date, new.shipment_id)
       is not distinct from (old.status, old.amount, old.currency, old.fx_rate, old.due_date, old.invoice_date, old.shipment_id) then return new; end if;
    v_old := jsonb_build_object('status', old.status, 'amount', old.amount, 'currency', old.currency, 'fx_rate', old.fx_rate, 'due_date', old.due_date, 'invoice_date', old.invoice_date);
  end if;
  -- A changed draft is checked again when it is issued.
  if new.status = 'Draft' then
    if tg_op = 'UPDATE' then perform private.drop_requests('{Invoice,Due date}', null, null, new.id, null); end if;
    return new;
  end if;
  v_issue := tg_op = 'INSERT' or old.status = 'Draft';
  if not v_issue then
    v_lower := new.shipment_id <> old.shipment_id or new.amount * new.fx_rate < old.amount * old.fx_rate;
    v_later := coalesce(new.due_date, new.invoice_date) > coalesce(old.due_date, old.invoice_date);
  end if;
  if not (v_issue or v_lower or v_later) then return new; end if;

  select s.customer_id into v_customer from public.shipments s where s.id = new.shipment_id;
  v_pct := private.invoice_discount(new);
  -- The days of an issued invoice keep counting from its first date.
  v_seen := new;
  if not v_issue then v_seen.invoice_date := least(new.invoice_date, old.invoice_date); end if;
  v_days := private.invoice_extra_days(v_seen);
  v_lower := (v_issue or v_lower) and v_pct is not null and private.above_limit('Invoice', v_pct, me);
  v_later := (v_issue or v_later) and v_days is not null and private.above_limit('Due date', v_days, me);
  if v_issue or v_lower then perform private.drop_requests('{Invoice}', null, null, new.id, null); end if;
  if v_issue or v_later then perform private.drop_requests('{Due date}', null, null, new.id, null); end if;
  if v_lower then
    perform private.ask_limit('Invoice', v_pct, me, v_customer, new.shipment_id, new.id, null, v_old,
      case when v_issue then jsonb_build_object('status', 'Issued') else '{}' end || jsonb_build_object('amount', new.amount, 'currency', new.currency, 'fx_rate', new.fx_rate));
  end if;
  if v_later then
    perform private.ask_limit('Due date', v_days, me, v_customer, new.shipment_id, new.id, null, v_old,
      case when v_issue then jsonb_build_object('status', 'Issued') else '{}' end || jsonb_build_object('due_date', new.due_date, 'invoice_date', new.invoice_date));
  end if;
  if v_issue and (v_lower or v_later) then new.status := 'Draft';
  else
    if v_lower then new.amount := old.amount; new.currency := old.currency; new.fx_rate := old.fx_rate; new.shipment_id := old.shipment_id; end if;
    if v_later then new.due_date := old.due_date; new.invoice_date := old.invoice_date; end if;
  end if;
  return new;
end $$;
create trigger a2_limit_invoice before insert or update on public.invoices for each row execute function private.limit_invoice();

-- ── 3. Costs the customer does not pay ────────────────────────────────────
create function private.write_off_total(l public.cost_lines)
returns numeric language sql stable security definer set search_path = '' as $$
  select round(coalesce(l.actual_amount, l.estimated_amount, 0) * private.high_rate(l.currency, l.fx_rate)
       + coalesce((select sum(coalesce(o.actual_amount, o.estimated_amount, 0) * o.fx_rate) from public.cost_lines o
                    where o.shipment_id = l.shipment_id and o.id <> l.id and not o.archived and not o.billable_to_customer), 0), 2)
$$;

create function private.limit_write_off()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.current_profile_id(); v_total numeric; v_customer uuid;
begin
  if private.limit_off() then return new; end if;
  if new.archived then
    if tg_op = 'UPDATE' then perform private.drop_requests('{Write-off}', null, null, null, new.id); end if;
    return new;
  end if;
  if new.billable_to_customer then return new; end if;
  if tg_op = 'UPDATE' and not old.billable_to_customer and not old.archived and new.shipment_id = old.shipment_id
     and coalesce(new.actual_amount, new.estimated_amount, 0) * new.fx_rate <= coalesce(old.actual_amount, old.estimated_amount, 0) * old.fx_rate then return new; end if;
  -- One at a time per file, so two costs at the same moment cannot both pass.
  select s.customer_id into v_customer from public.shipments s where s.id = new.shipment_id for no key update;
  v_total := private.write_off_total(new);
  if tg_op = 'UPDATE' then perform private.drop_requests('{Write-off}', null, null, null, new.id); end if;
  if not private.above_limit('Write-off', v_total, me) then return new; end if;
  perform private.ask_limit('Write-off', v_total, me, v_customer, new.shipment_id, null, new.id, '{"billable_to_customer": true}',
    jsonb_build_object('billable_to_customer', false, 'category', new.category, 'amount', coalesce(new.actual_amount, new.estimated_amount, 0), 'currency', new.currency));
  new.billable_to_customer := true;
  return new;
end $$;
create trigger a2_limit_write_off before insert or update on public.cost_lines for each row execute function private.limit_write_off();

-- ── 4. Credit terms of a customer ─────────────────────────────────────────
create function private.limit_credit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.current_profile_id(); v_old integer := 0; v_extra integer;
begin
  if (select auth.uid()) is null then                                                                 -- system / service role
    if tg_op = 'INSERT' or new.credit_terms_days <> old.credit_terms_days then new.credit_agreed_days := new.credit_terms_days; end if;
    return new;
  end if;
  if private.limit_off() then return new; end if;
  if tg_op = 'INSERT' then new.credit_agreed_days := 0;
  else new.credit_agreed_days := old.credit_agreed_days; v_old := old.credit_terms_days;
  end if;
  if new.credit_terms_days = v_old then return new; end if;
  if tg_op = 'UPDATE' then perform private.drop_requests('{Credit terms}', null, new.id, null, null); end if;
  if new.credit_terms_days < v_old then
    new.credit_agreed_days := least(new.credit_agreed_days, new.credit_terms_days);
    return new;
  end if;
  v_extra := new.credit_terms_days - new.credit_agreed_days;
  if private.above_limit('Credit terms', v_extra, me) then
    perform private.ask_limit('Credit terms', v_extra, me, new.id, null, null, null, jsonb_build_object('credit_terms_days', v_old), jsonb_build_object('credit_terms_days', new.credit_terms_days));
    new.credit_terms_days := v_old;
  end if;
  return new;
end $$;
create trigger a2_limit_credit before insert or update on public.customers for each row execute function private.limit_credit();

-- ── The decision ──────────────────────────────────────────────────────────
-- An approved invoice is issued by the system, also when a desk lead approved the discount.
create or replace function private.money_controls()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_role text := public.current_role_name()::text;
begin
  if private.limit_off() or v_role in ('Finance', 'Operations Manager', 'Managing Director', 'Admin') then return new; end if;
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

create function public.decide_limit(p_id uuid, p_approve boolean, p_reason text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.current_profile_id();
  v_role text := public.current_role_name()::text;
  q public.limit_requests; s public.shipments; i public.invoices; l public.cost_lines; c public.customers;
  v numeric;
begin
  if me is null or v_role is null then raise exception 'Your account is not active'; end if;
  select * into q from public.limit_requests r where r.id = p_id for update;
  if q.id is null then raise exception 'This request is not there any more'; end if;
  if q.status <> 'Waiting' then raise exception 'This request was already answered (%)', lower(q.status); end if;

  if not p_approve then
    if q.requested_by = me then
      update public.limit_requests r set status = 'Withdrawn', decided_at = now(), reason = nullif(trim(p_reason), '') where r.id = q.id;
      if q.invoice_id is not null then perform private.drop_requests('{Invoice,Due date}', null, null, q.invoice_id, null, 'Withdrawn'); end if;
      return 'Withdrawn';
    end if;
    if v_role not in ('Desk Lead', 'Finance', 'Operations Manager', 'Managing Director', 'Admin') then
      raise exception 'Only a desk lead, finance or a manager can reject a request';
    end if;
    if nullif(trim(p_reason), '') is null then raise exception 'Give a reason when rejecting'; end if;
    update public.limit_requests r set status = 'Rejected', decided_by = me, decided_at = now(), reason = trim(p_reason) where r.id = q.id;
    return 'Rejected';
  end if;

  if q.requested_by = me then raise exception 'You cannot approve your own request'; end if;
  -- Worked out again: the file may have changed since it was asked.
  v := q.measure;
  if q.kind = 'Quote' then
    select * into s from public.shipments x where x.id = q.shipment_id for update;
    if private.is_invoiced(s) then raise exception 'This file already has an invoice, so its quote can no longer change. Reject the request'; end if;
    s.quoted_amount := (q.new_value ->> 'quoted_amount')::numeric; s.currency := q.new_value ->> 'currency'; s.fx_rate := (q.new_value ->> 'fx_rate')::numeric;
    v := coalesce(private.quote_discount(s), v);
  elsif q.kind in ('Invoice', 'Due date') then
    select * into i from public.invoices x where x.id = q.invoice_id for update;
    if q.kind = 'Invoice' then
      i.amount := (q.new_value ->> 'amount')::numeric; i.currency := q.new_value ->> 'currency'; i.fx_rate := (q.new_value ->> 'fx_rate')::numeric;
      v := coalesce(private.invoice_discount(i), v);
    else
      i.due_date := (q.new_value ->> 'due_date')::date; i.invoice_date := (q.new_value ->> 'invoice_date')::date;
      -- Counted from the invoice date, not from today: waiting for an answer must not make the credit shorter.
      v := greatest(v, private.invoice_extra_days(i));
    end if;
  elsif q.kind = 'Write-off' then
    perform 1 from public.shipments x where x.id = q.shipment_id for no key update;
    select * into l from public.cost_lines x where x.id = q.cost_line_id for update;
    v := private.write_off_total(l);
  else
    select * into c from public.customers x where x.id = q.customer_id for update;
    v := (q.new_value ->> 'credit_terms_days')::int - c.credit_agreed_days;
  end if;
  if private.above_limit(q.kind, v, me) then
    raise exception 'Above your approval limit: this is % %', trim(to_char(v, 'FM999,999,999,990.##'), '.'),
      case when q.kind in ('Quote', 'Invoice') then 'percent' when q.kind = 'Write-off' then 'GHS' else 'days' end;
  end if;

  update public.limit_requests r set status = 'Approved', measure = v, decided_by = me, decided_at = now(), reason = nullif(trim(p_reason), '') where r.id = q.id;
  perform set_config('connex.limit_ok', 'on', true);
  if q.kind = 'Quote' then
    update public.shipments x set quoted_amount = s.quoted_amount, currency = s.currency, fx_rate = s.fx_rate, quote_by = me where x.id = q.shipment_id;
  elsif q.kind in ('Invoice', 'Due date') then
    if q.new_value ->> 'status' = 'Issued' then
      -- An invoice that is both low and late needs both answers.
      if not exists (select 1 from public.limit_requests r where r.invoice_id = q.invoice_id and r.status = 'Waiting') then
        update public.invoices x set status = 'Issued' where x.id = q.invoice_id and x.status = 'Draft';
      end if;
    elsif q.kind = 'Invoice' then
      update public.invoices x set amount = i.amount, currency = i.currency, fx_rate = i.fx_rate where x.id = q.invoice_id;
    else
      update public.invoices x set due_date = i.due_date, invoice_date = i.invoice_date where x.id = q.invoice_id;
    end if;
  elsif q.kind = 'Write-off' then
    update public.cost_lines x set billable_to_customer = false where x.id = q.cost_line_id;
  else
    update public.customers x set credit_terms_days = (q.new_value ->> 'credit_terms_days')::int, credit_agreed_days = (q.new_value ->> 'credit_terms_days')::int where x.id = q.customer_id;
  end if;
  perform set_config('connex.limit_ok', 'off', true);
  return 'Approved';
end $$;
revoke execute on function public.decide_limit(uuid, boolean, text) from public, anon;
grant execute on function public.decide_limit(uuid, boolean, text) to authenticated;
