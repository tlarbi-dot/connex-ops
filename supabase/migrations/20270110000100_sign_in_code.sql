-- A second step at sign-in: after the password, a code from an authenticator app on the phone.
-- Anyone can set it up. The Managing Director can require it from everybody ('access.sign_in_code').
-- The database checks it too: a password alone opens nothing once a code is set up or required.

insert into public.settings (key, value)
select 'access.sign_in_code', '{"everyone": false}'
 where not exists (select 1 from public.settings where key = 'access.sign_in_code');

/** What is still missing from this sign-in: 'code' = type the code, 'setup' = connect a phone first, 'ok' = nothing. */
create or replace function public.sign_in_step() returns text
language plpgsql stable security definer set search_path to '' as $$
begin
  if auth.uid() is null or auth.jwt() ->> 'aal' = 'aal2' then return 'ok'; end if;
  if exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified') then return 'code'; end if;
  if exists (select 1 from public.settings s where s.key = 'access.sign_in_code' and not s.archived and s.value ->> 'everyone' = 'true') then return 'setup'; end if;
  return 'ok';
end $$;
revoke all on function public.sign_in_step() from public, anon;
grant execute on function public.sign_in_step() to authenticated, service_role;

-- Every access rule rests on these four, so an unfinished sign-in is nobody.
create or replace function public.current_profile_id() returns uuid
language plpgsql stable security definer set search_path to '' as $$
declare pid uuid;
begin
  if auth.uid() is null or public.sign_in_step() <> 'ok' then return null; end if;
  select p.id into pid from public.profiles p
   where p.user_id = auth.uid() and not p.archived limit 1;
  return pid;
end $$;

create or replace function public.current_role_name() returns public.user_role
language plpgsql stable security definer set search_path to '' as $$
declare r public.user_role;
begin
  if public.sign_in_step() <> 'ok' then return null; end if;
  select p.role into r from public.profiles p
   where p.user_id = auth.uid() and p.active and not p.archived;
  return r;
end $$;

create or replace function public.is_active_user() returns boolean
language plpgsql stable security definer set search_path to '' as $$
begin
  return public.sign_in_step() = 'ok'
     and exists (select 1 from public.profiles p
                  where p.user_id = auth.uid() and p.active and not p.archived);
end $$;

create or replace function public.is_manager() returns boolean
language plpgsql stable security definer set search_path to '' as $$
begin
  return public.sign_in_step() = 'ok'
     and exists (select 1 from public.profiles p
                  where p.user_id = auth.uid() and p.active and not p.archived
                    and p.role in ('Admin', 'Managing Director', 'Operations Manager'));
end $$;

-- People may read their own profile before the code (the sign-in page needs it), but not change it.
drop policy if exists "Finish signing in first" on public.profiles;
create policy "Finish signing in first" on public.profiles as restrictive for update to authenticated
  using ((select public.sign_in_step()) = 'ok') with check ((select public.sign_in_step()) = 'ok');

/** Who has connected a phone. For managers only. */
create or replace function public.sign_in_codes() returns setof uuid
language sql stable security definer set search_path to '' as $$
  select p.id from public.profiles p
   where (select public.is_manager())
     and exists (select 1 from auth.mfa_factors f where f.user_id = p.user_id and f.status = 'verified')
$$;
revoke all on function public.sign_in_codes() from public, anon;
grant execute on function public.sign_in_codes() to authenticated, service_role;

/** For somebody who lost their phone: forgets the phone and signs them out everywhere. */
create or replace function public.reset_sign_in_code(p_profile_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare v_user uuid;
begin
  if not public.is_manager() then raise exception 'Only a manager can reset a sign-in code'; end if;
  if p_profile_id = public.current_profile_id() then raise exception 'Change your own phone on the page Your account'; end if;
  if not public.is_managing_director()
     and exists (select 1 from public.profiles p where p.id = p_profile_id and p.role = 'Managing Director') then
    raise exception 'Only a Managing Director can reset this sign-in code';
  end if;
  select p.user_id into v_user from public.profiles p where p.id = p_profile_id;
  if v_user is null then raise exception 'This person has no login yet'; end if;
  insert into public.audit_log (table_name, record_id, action, new_values, user_id, auth_uid)
  values ('profiles', p_profile_id, 'update', '{"sign_in_code": "reset by a manager"}', public.current_profile_id(), auth.uid());
  delete from auth.mfa_factors where user_id = v_user;
  delete from auth.sessions where user_id = v_user;
end $$;
revoke all on function public.reset_sign_in_code(uuid) from public, anon;
grant execute on function public.reset_sign_in_code(uuid) to authenticated, service_role;
