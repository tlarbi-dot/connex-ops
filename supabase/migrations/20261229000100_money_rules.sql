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
