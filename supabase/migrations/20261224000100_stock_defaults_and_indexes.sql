-- Only adds: one view, two settings and five indexes. No existing record is changed.

-- ── Stock on hand, counted from every movement ever recorded ─────────────
-- security_invoker: the reader's own row-level security applies.
create view public.warehouse_stock with (security_invoker = true) as
select m.customer_id, c.name as customer_name, lower(m.item) as item_key, min(m.item) as item, m.unit,
       sum(case when m.movement_type = 'Dispatch' then -m.quantity else m.quantity end) as quantity,
       string_agg(distinct m.location, ', ') as locations,
       max(m.moved_at) as last_moved_at
  from public.warehouse_movements m
  join public.customers c on c.id = m.customer_id
 where not m.archived
 group by m.customer_id, c.name, lower(m.item), m.unit;

revoke all on public.warehouse_stock from public, anon, authenticated, service_role;
grant select on public.warehouse_stock to authenticated, service_role;

-- ── Values that used to be fixed in the program ──────────────────────────
insert into public.settings (key, value, description) values
  ('thresholds.margin', '{"amber_pct":80,"red_pct":65}', 'Customer margin on the Finance page: amber below the first %, red below the second.'),
  ('form_defaults', '{"port_of_discharge":"Tema","currency":"USD","regimes":["Transit","Transshipment","Warehousing","Free zone","Temporary import","Re-export"]}',
   'What a new file starts with, and the customs regimes to choose from.')
on conflict (key) do nothing;

-- ── Latest first: the lists on the Command Center and the Warehouse ──────
create index milestones_changed_at_idx on public.milestones (changed_at desc);
create index shipment_steps_completed_at_idx on public.shipment_steps (completed_at desc) where completed_at is not null;
create index comments_created_at_idx on public.comments (created_at desc) where not archived;
create index documents_received_at_idx on public.documents (received_at desc) where not archived;
create index warehouse_movements_moved_at_idx on public.warehouse_movements (moved_at desc) where not archived;
