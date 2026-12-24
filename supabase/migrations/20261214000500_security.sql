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
