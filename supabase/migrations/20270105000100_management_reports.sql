-- Management reports: the text the AI wrote, edited by the people who may open the Monthly dashboard, with the figures it was based on.

/* The Managing Director, and the people they chose for the Monthly dashboard. The same rule as canSeeMonthly() in the app. */
create function public.can_see_monthly()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(public.current_role_name()::text = 'Managing Director'
    or (public.can_see_prices() and exists (
      select 1 from public.settings s where s.key = 'access.monthly' and not s.archived
        and coalesce(s.value -> 'people', '[]') ? public.current_profile_id()::text)), false)
$$;
revoke execute on function public.can_see_monthly() from public, anon;
grant execute on function public.can_see_monthly() to authenticated;

create table public.management_reports (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  -- A month ('2026-12') or the week that ended on a day ('2026-12-27')
  period      text not null check (period ~ '^\d{4}-\d\d(-\d\d)?$'),
  currency    text not null check (currency in ('USD', 'GHS')),
  -- [{"label","value","before"}] as they were when the report was written
  figures     jsonb not null check (jsonb_typeof(figures) = 'array'),
  -- {"headline","summary","good":[],"concerns":[],"actions":[{"what","why","owner","owner_id","days","added"}],"check":[]}
  report      jsonb not null check (jsonb_typeof(report) = 'object')
);
comment on table public.management_reports is 'Management reports written by the AI and edited by management';
create index management_reports_period_idx on public.management_reports (period desc, created_at desc);
create index management_reports_created_by_idx on public.management_reports (created_by);
create index management_reports_updated_by_idx on public.management_reports (updated_by);

alter table public.management_reports enable row level security;
create policy "Chosen people read" on public.management_reports for select to authenticated using ((select public.can_see_monthly()));
create policy "Chosen people add" on public.management_reports for insert to authenticated with check ((select public.can_see_monthly()) and (select public.can_write()));
create policy "Chosen people edit" on public.management_reports for update to authenticated
  using ((select public.can_see_monthly()) and (select public.can_write())) with check ((select public.can_see_monthly()) and (select public.can_write()));
revoke all on public.management_reports from public, anon, authenticated;
grant select, insert, update on public.management_reports to authenticated;
grant all on public.management_reports to service_role;

create trigger a_set_row_meta before insert or update on public.management_reports for each row execute function private.set_row_meta();
create trigger z_write_audit after insert or update or delete on public.management_reports for each row execute function private.write_audit();

-- The audit log keeps a copy of every report, so there too only the same people may read it.
alter policy "Managers read" on public.audit_log
  using ((select public.is_manager()) and (table_name <> 'management_reports' or (select public.can_see_monthly())));
