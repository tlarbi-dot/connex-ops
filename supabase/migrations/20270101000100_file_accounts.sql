-- The money of a file as accounts: every cost on its own cost line (expected, actual, paid), what the customer
-- refunds kept apart from what Connex pays itself, and invoices split into our fee and refunded charges.

-- ── 1. The cost lines ─────────────────────────────────────────────────────
alter type public.cost_category add value if not exists 'EPA fee' before 'Other';
alter type public.cost_category add value if not exists 'GSA fee' before 'Other';
alter type public.cost_category add value if not exists 'COC' before 'Other';
alter type public.cost_category add value if not exists 'Phyto fee' before 'Other';
alter type public.cost_category add value if not exists 'Detention' before 'Other';
alter type public.cost_category add value if not exists 'UCL' before 'Other';
alter type public.cost_category add value if not exists 'State warehouse rent' before 'Other';

alter table public.cost_lines
  add column description text,
  add column supplier text,
  add column bill_no text,
  add column booked_on date not null default current_date,
  add column paid_on date,
  add column paid_how text,
  add column paid_by uuid references public.profiles(id) on delete set null,
  add column from_request boolean not null default false;
comment on column public.cost_lines.billable_to_customer is 'True: the customer refunds this cost, so it does not lower the profit. False: a cost of Connex itself';
comment on column public.cost_lines.paid_on is 'Paid without a payment request, for example from a cash advance. Requests keep their own dates';
comment on column public.cost_lines.from_request is 'Booked by the system when a payment was asked for. Goes away when that request is rejected';
create index cost_lines_paid_by_idx on public.cost_lines (paid_by);

alter table public.payment_requests
  add column cost_line_id uuid references public.cost_lines(id) on delete restrict,
  add column cost_category public.cost_category;
create index payment_requests_cost_line_id_idx on public.payment_requests (cost_line_id);

alter table public.invoices add column refund_amount numeric(14,2) not null default 0;
alter table public.invoices add constraint invoices_refund_within_amount check (refund_amount >= 0 and refund_amount <= amount);
comment on column public.invoices.refund_amount is 'The part of the amount that pays back costs. The rest is our fee';

-- ── 2. Who books costs: everyone except Field Clerks and viewers ──────────
create or replace function public.can_work(p_area text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_role text := public.current_role_name()::text;
begin
  if v_role is null or v_role = 'Viewer' then return false; end if;
  return case v_role
    when 'Documentation Officer'    then p_area in ('file', 'papers', 'check_papers', 'drop', 'costs')
    when 'Customer Service Officer' then p_area in ('file', 'papers', 'customers', 'drop', 'costs')
    when 'Field Clerk'              then p_area in ('papers', 'field', 'drop')
    when 'Invoicing Officer'        then p_area in ('file', 'costs', 'drop')
    else true end;                                                  -- everyone else: as before
end $$;

-- ── 3. The totals of a file ───────────────────────────────────────────────
-- What was paid on a cost through payment requests, in the currency of the cost.
create function private.cost_paid(l public.cost_lines)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(round(sum(case when p.currency = l.currency then p.amount else p.amount * p.fx_rate / l.fx_rate end), 2), 0)
    from public.payment_requests p where p.cost_line_id = l.id and not p.archived and p.status in ('Paid', 'Receipted')
$$;

-- actual_cost: our own booked costs, the bill where it is known, else what is expected (the accrual).
-- estimated_cost stays what was planned. invoiced_amount: our fee on the invoices, without refunded charges.
create function private.file_money(p_shipment uuid, p_costs boolean, p_invoices boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.shipments; v_cost numeric; v_fee numeric;
begin
  select * into s from public.shipments x where x.id = p_shipment for no key update;
  if s.id is null then return; end if;
  v_cost := s.actual_cost; v_fee := s.invoiced_amount;
  if p_costs then
    select round(sum(coalesce(l.actual_amount, l.estimated_amount, 0) * case when l.currency = s.currency then 1 else l.fx_rate / s.fx_rate end), 2) into v_cost
      from public.cost_lines l where l.shipment_id = s.id and not l.archived and not l.billable_to_customer;
  end if;
  if p_invoices then
    -- An invoice with refunded charges only says nothing about our fee.
    select nullif(round(sum((i.amount - i.refund_amount) * case when i.currency = s.currency then 1 else i.fx_rate / s.fx_rate end), 2), 0) into v_fee
      from public.invoices i where i.shipment_id = s.id and not i.archived;
  end if;
  if (v_cost, v_fee) is distinct from (s.actual_cost, s.invoiced_amount) then
    update public.shipments x set actual_cost = v_cost, invoiced_amount = v_fee where x.id = s.id;
  end if;
end $$;

create function private.money_to_file()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'shipments' then
    -- Another currency or rate of the file: the totals are worked out again.
    perform private.file_money(new.id, exists (select 1 from public.cost_lines l where l.shipment_id = new.id),
                               exists (select 1 from public.invoices i where i.shipment_id = new.id and not i.archived));
  else
    perform private.file_money(new.shipment_id, tg_table_name = 'cost_lines', tg_table_name = 'invoices');
    if tg_op = 'UPDATE' and old.shipment_id <> new.shipment_id then
      perform private.file_money(old.shipment_id, tg_table_name = 'cost_lines', tg_table_name = 'invoices');
    end if;
  end if;
  return null;
end $$;
create trigger r_money_to_file after insert or update on public.cost_lines for each row execute function private.money_to_file();
create trigger r_money_to_file after insert or update on public.invoices for each row execute function private.money_to_file();
create trigger r_money_to_file after update of currency, fx_rate on public.shipments for each row
  when ((old.currency, old.fx_rate) is distinct from (new.currency, new.fx_rate)) execute function private.money_to_file();

-- The expected cost no longer follows the cost lines, so a price list may always set it.
create or replace function private.price_from_card(p_shipment uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.shipments; v record;
begin
  select * into s from public.shipments x where x.id = p_shipment;
  if s.price_manual or s.invoiced_amount is not null then return; end if;
  select * into v from private.card_price(s);
  if v.revenue is null then return; end if;
  perform set_config('connex.auto_price', 'on', true);
  update public.shipments x set currency = v.currency, quoted_amount = v.revenue, estimated_cost = v.cost where x.id = s.id;
  perform set_config('connex.auto_price', 'off', true);
end $$;

-- ── 4. Rules of a cost line ───────────────────────────────────────────────
create function private.cost_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.current_profile_id(); v_asked boolean; v_paid numeric;
begin
  new.description := nullif(trim(new.description), ''); new.supplier := nullif(trim(new.supplier), ''); new.bill_no := nullif(trim(new.bill_no), '');
  if auth.uid() is null or pg_trigger_depth() > 1 then return new; end if;                             -- the system itself
  if tg_op = 'INSERT' then
    if new.paid_on is not null then raise exception 'Book the cost first. Finance or a manager then marks it as paid'; end if;
    new.paid_how := null; new.paid_by := null; new.from_request := false;
    return new;
  end if;
  new.from_request := old.from_request; new.paid_by := old.paid_by; new.created_by := old.created_by;
  v_asked := exists (select 1 from public.payment_requests p where p.cost_line_id = new.id and not p.archived and p.status not in ('Draft', 'Rejected'));

  if new.paid_on is distinct from old.paid_on then
    if public.current_role_name()::text not in ('Finance', 'Operations Manager', 'Managing Director', 'Admin') then
      raise exception 'Only finance or a manager can mark a cost as paid';
    end if;
    if new.paid_on is null then new.paid_how := null; new.paid_by := null;
    else
      if old.created_by = me then raise exception 'You booked this cost, so someone else must mark it as paid'; end if;
      if v_asked then raise exception 'This cost has a payment request. Record the payment there'; end if;
      if new.paid_on > current_date then raise exception 'The payment date is still to come'; end if;
      if nullif(trim(new.paid_how), '') is null then raise exception 'Say how it was paid'; end if;
      new.actual_amount := coalesce(new.actual_amount, new.estimated_amount);
      if new.actual_amount is null then raise exception 'Type the actual amount first'; end if;
      new.paid_by := me;
    end if;
  elsif new.paid_on is null then new.paid_how := null;
  elsif (new.actual_amount, new.currency, new.shipment_id, new.archived) is distinct from (old.actual_amount, old.currency, old.shipment_id, old.archived) then
    raise exception 'This cost is already paid. Finance or a manager can take the payment back first';
  end if;

  if v_asked then
    if new.archived and not old.archived then raise exception 'This cost has a payment request. Reject the request first'; end if;
    if (new.currency, new.shipment_id) is distinct from (old.currency, old.shipment_id) then raise exception 'This cost has a payment request, so its currency and file cannot change'; end if;
    v_paid := private.cost_paid(new);
    if new.actual_amount is distinct from old.actual_amount and v_paid > 0 and coalesce(new.actual_amount, 0) < v_paid then
      raise exception 'The actual amount cannot be less than what is already paid (% %)', new.currency, v_paid;
    end if;
  end if;
  return new;
end $$;
create trigger b_cost_rules before insert or update on public.cost_lines for each row execute function private.cost_rules();

-- ── 5. A payment request belongs to a cost ────────────────────────────────
create function private.request_to_cost()
returns trigger language plpgsql security definer set search_path = '' as $$
declare l public.cost_lines; v_cat text;
begin
  if tg_op = 'UPDATE' and old.status <> 'Draft' and old.cost_line_id is not null then
    new.cost_line_id := old.cost_line_id; new.cost_category := old.cost_category;
    return new;
  end if;
  if new.cost_line_id is not null then
    select * into l from public.cost_lines x where x.id = new.cost_line_id for update;
    if l.id is null or l.shipment_id is distinct from new.shipment_id then raise exception 'Choose a cost of this file'; end if;
    if l.archived then raise exception 'This cost was removed from the file'; end if;
    if l.paid_on is not null then raise exception 'This cost is already paid'; end if;
    new.cost_category := l.category;
    return new;
  end if;
  if new.archived or new.shipment_id is null or new.status in ('Draft', 'Rejected') then return new; end if;

  if new.cost_category is null then
    -- Nobody chose a cost (Drop a folder): take the one that was expected, else book a new one.
    v_cat := case new.payee_type::text when 'Customs' then 'Duty' when 'GPHA' then 'Port charges' when 'Terminal' then 'Terminal'
                                       when 'Shipping Line' then 'Shipping line' when 'Transporter' then 'Transport' else 'Other' end;
    new.cost_category := v_cat::public.cost_category;
    -- "Other" says too little to be sure it is the same cost.
    if v_cat <> 'Other' then
      select x.id into new.cost_line_id from public.cost_lines x
       where x.shipment_id = new.shipment_id and not x.archived and x.category = new.cost_category and x.paid_on is null
         and (x.actual_amount is null or (x.currency = new.currency and x.actual_amount >= new.amount))
         and not exists (select 1 from public.payment_requests p where p.cost_line_id = x.id and not p.archived and p.status not in ('Draft', 'Rejected'))
       order by (x.actual_amount = new.amount) desc nulls last, x.created_at limit 1 for update;
      if new.cost_line_id is not null then return new; end if;
    end if;
  end if;
  insert into public.cost_lines (shipment_id, category, description, supplier, actual_amount, currency, fx_rate, from_request)
  values (new.shipment_id, new.cost_category, case when new.cost_category::text = 'Other' then new.payee end, new.payee, new.amount, new.currency, new.fx_rate, true)
  returning id into new.cost_line_id;
  return new;
end $$;
create trigger e_request_to_cost before insert or update on public.payment_requests for each row execute function private.request_to_cost();

-- Paid: the cost knows its actual amount. Rejected: a cost that was only booked for this request goes away.
create function private.request_answered()
returns trigger language plpgsql security definer set search_path = '' as $$
declare l public.cost_lines; v_paid numeric;
begin
  if new.cost_line_id is null or (new.status, new.archived) is not distinct from (old.status, old.archived) then return null; end if;
  select * into l from public.cost_lines x where x.id = new.cost_line_id for update;
  if new.status in ('Paid', 'Receipted') and not new.archived then
    v_paid := private.cost_paid(l);
    if l.actual_amount is null or l.actual_amount < v_paid then
      update public.cost_lines x set actual_amount = v_paid where x.id = l.id;
    end if;
  elsif l.from_request and (new.status = 'Rejected' or new.archived)
    and not exists (select 1 from public.payment_requests p where p.cost_line_id = l.id and not p.archived and p.status not in ('Draft', 'Rejected')) then
    update public.cost_lines x set archived = true where x.id = l.id and not x.archived;
  end if;
  return null;
end $$;
create trigger o_request_answered after update on public.payment_requests for each row execute function private.request_answered();

-- ── 6. Invoices: the discount looks at our fee only ───────────────────────
create or replace function private.invoice_discount(i public.invoices)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare s public.shipments; v_total numeric;
begin
  -- Refunded charges only: the fee comes on another invoice.
  if i.refund_amount > 0 and i.refund_amount = i.amount then return null; end if;
  select * into s from public.shipments x where x.id = i.shipment_id;
  if coalesce(s.quoted_amount, 0) <= 0 then return null; end if;
  select coalesce(sum(case when o.currency = s.currency then o.amount - o.refund_amount else (o.amount - o.refund_amount) * o.fx_rate / s.fx_rate end), 0) into v_total
    from public.invoices o where o.shipment_id = i.shipment_id and o.id <> i.id and not o.archived and o.status <> 'Draft';
  v_total := v_total + case when i.currency = s.currency then i.amount - i.refund_amount
                            else (i.amount - i.refund_amount) * private.low_rate(i.currency, i.fx_rate) / s.fx_rate end;
  return round((1 - v_total / s.quoted_amount) * 100, 2);
end $$;

create function private.refund_rule()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.refund_amount <> old.refund_amount and old.status <> 'Draft' then raise exception 'This invoice is already issued, so its split cannot change'; end if;
  return new;
end $$;
create trigger b_refund_rule before update on public.invoices for each row execute function private.refund_rule();

revoke all on function private.cost_paid(public.cost_lines), private.file_money(uuid, boolean, boolean), private.money_to_file(), private.cost_rules(),
  private.request_to_cost(), private.request_answered(), private.refund_rule() from public, anon, authenticated;
