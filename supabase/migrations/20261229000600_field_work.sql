-- Step 6: the phone screen of the Field Clerk.

/* The trucks of one file, or, without a file, every truck somebody still has to do something about:
   on its way, or delivered without a proof of delivery. Without the rate, and only for a Field Clerk, as before. */
create or replace function public.field_trucks(p_shipment_id uuid default null)
returns setof public.transport_jobs language sql stable security definer set search_path = '' as $$
  select (jsonb_populate_record(j, '{"rate":null}')).*
    from public.transport_jobs j
   where (select public.current_role_name()::text = 'Field Clerk')
     and (j.shipment_id = p_shipment_id
          or (p_shipment_id is null and not j.archived
              and (j.status in ('Planned', 'Dispatched', 'In transit') or (j.status = 'Delivered' and j.pod_doc_id is null))))
$$;

/* As before, and safe when two people press at the same time:
   a delivered truck does not go back on the road, and adding its photo later keeps the time it was delivered. */
create or replace function public.field_truck_step(p_id uuid, p_status public.transport_status, p_at timestamptz default null, p_pod_doc_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_at timestamptz := coalesce(p_at, now()); j public.transport_jobs;
begin
  if not public.can_work('field') then raise exception 'Your role cannot update trucks'; end if;
  select * into j from public.transport_jobs x where x.id = p_id and not x.archived for update;
  if not found then raise exception 'That truck is no longer on the file'; end if;
  if j.status = 'Delivered' and p_status <> 'Delivered' then raise exception 'This truck has already delivered'; end if;
  if p_pod_doc_id is not null and not exists (select 1 from public.documents d
       where d.id = p_pod_doc_id and d.shipment_id = j.shipment_id and not d.archived) then
    raise exception 'The proof of delivery must be a paper on this file';
  end if;
  update public.transport_jobs x set status = p_status,
         pickup_at = case when p_status in ('Dispatched', 'In transit') then v_at else x.pickup_at end,
         delivered_at = case when p_status = 'Delivered' then coalesce(p_at, x.delivered_at, now()) else x.delivered_at end,
         pod_doc_id = case when p_status = 'Delivered' then coalesce(p_pod_doc_id, x.pod_doc_id) else x.pod_doc_id end
   where x.id = p_id;
end $$;
