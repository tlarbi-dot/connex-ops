-- Waybill (CMR) / proof of delivery: the paper that goes with every truck.
-- Booking a truck prepares its waybill. The file, the container, the truck and earlier waybills fill it in.

create table public.waybills (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  archived    boolean not null default false,
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  transport_job_id uuid references public.transport_jobs(id) on delete restrict,
  container_id uuid references public.containers(id) on delete set null,
  waybill_no  text not null unique,            -- 20260115-200123-45678: date, file, last 5 of the container
  status      text not null default 'Draft' check (status in ('Draft', 'Printed', 'Signed', 'Cancelled')),
  -- A. Job and customs
  job_ref     text,                            -- register number / file number
  delivery_date date not null default current_date,
  client      text,
  client_ref  text,
  declaration_no text,
  release_date date,
  bl_no       text,
  vessel      text,
  discharge_point text,
  terminal    text,
  -- B. Consignor and consignee
  shipper     text,
  receiver    text,
  receiver_phone text,
  receiver_contact text,
  delivery_address text,
  -- C. Transport, container and seals
  transporter text,
  truck_no    text,
  driver_name text,
  driver_id_no text,
  driver_phone text,
  container_size text,
  container_no text,
  container_no_2 text,
  seal_departure text,
  seal_arrival text,
  -- D. Goods: [{"marks","goods","pkgs","type","kg","cbm"}]
  items       jsonb not null default '[]' check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 8),
  -- E. Condition on delivery
  conditions  text[] not null default '{}' check (conditions <@ array['Received in good order', 'Shortage', 'Damage / breakage', 'Wet / contaminated',
                'Seals intact on arrival', 'Seals broken / tampered', 'Packaging compromised', 'Partial delivery']),
  remarks     text,
  -- F. Signatures
  officer_name text,
  received_by text,
  signed_doc_id uuid references public.documents(id) on delete restrict,
  constraint waybills_signed_copy check (status <> 'Signed' or signed_doc_id is not null)
);
comment on table public.waybills is 'Waybill (CMR) / proof of delivery, one for each truck';
create unique index waybills_one_per_truck on public.waybills (transport_job_id) where transport_job_id is not null and status <> 'Cancelled' and not archived;
create index waybills_shipment_idx on public.waybills (shipment_id);
create index waybills_job_idx on public.waybills (transport_job_id);
create index waybills_container_idx on public.waybills (container_id);
create index waybills_signed_doc_idx on public.waybills (signed_doc_id);
create index waybills_created_by_idx on public.waybills (created_by);
create index waybills_updated_by_idx on public.waybills (updated_by);
create index waybills_date_idx on public.waybills (delivery_date desc);
create index waybills_truck_idx on public.waybills (upper(truck_no));

alter table public.waybills enable row level security;
create policy "Active staff read" on public.waybills for select to authenticated using ((select public.is_active_user()));
create policy "Active staff add" on public.waybills for insert to authenticated with check ((select public.can_work('papers')));
create policy "Active staff edit" on public.waybills for update to authenticated using ((select public.can_work('papers'))) with check ((select public.can_work('papers')));
revoke all on public.waybills from public, anon, authenticated;
grant select, insert, update on public.waybills to authenticated;
grant all on public.waybills to service_role;

-- What is printed on every waybill besides the address: typed by a manager on the Waybill page.
insert into public.settings (key, value, description) values
  ('waybill', '{"reg_no": "", "tin": "", "claim_days": 7}', 'Company numbers and claim days printed on the waybill')
on conflict (key) do nothing;

-- ── Filling in ────────────────────────────────────────────────────────────
-- Fills the empty boxes only. What somebody typed is never changed.
create function private.fill_waybill(w public.waybills)
returns public.waybills language plpgsql stable security definer set search_path = '' as $$
declare s public.shipments; cu public.customers; j public.transport_jobs; c public.containers; was public.waybills; tr public.waybills; v_alone boolean;
begin
  select * into s from public.shipments x where x.id = w.shipment_id;
  select * into cu from public.customers x where x.id = s.customer_id;
  select * into j from public.transport_jobs x where x.id = w.transport_job_id;
  w.container_id := coalesce(w.container_id, j.container_id);
  select * into c from public.containers x where x.id = w.container_id and x.shipment_id = w.shipment_id;
  w.container_id := c.id;
  -- The last waybill of the same customer knows where to deliver and whom to ask for.
  select b.* into was from public.waybills b join public.shipments x on x.id = b.shipment_id
   where x.customer_id = s.customer_id and b.id <> w.id and b.status <> 'Cancelled' and b.delivery_address is not null order by b.created_at desc limit 1;

  w.job_ref := concat_ws(' / ', nullif(trim(s.register_no), ''), s.file_ref);
  w.client := coalesce(w.client, cu.name);
  w.declaration_no := coalesce(w.declaration_no, s.declaration_no);
  w.release_date := coalesce(w.release_date, s.cleared_on);
  w.bl_no := coalesce(w.bl_no, s.bl_or_awb_no);
  w.vessel := coalesce(w.vessel, s.vessel_or_flight);
  w.discharge_point := coalesce(w.discharge_point, s.port_of_discharge);
  w.shipper := coalesce(w.shipper, s.shipper);
  w.receiver := coalesce(w.receiver, cu.name);
  w.delivery_address := coalesce(w.delivery_address, j.delivery_address, was.delivery_address);
  if w.receiver_contact is null and w.receiver_phone is null and w.delivery_address is not distinct from was.delivery_address then
    w.receiver_contact := was.receiver_contact; w.receiver_phone := was.receiver_phone;
  end if;

  w.transporter := coalesce(w.transporter, j.transporter);
  w.truck_no := coalesce(w.truck_no, j.truck_no);
  w.driver_name := coalesce(w.driver_name, j.driver_name);
  w.driver_phone := coalesce(w.driver_phone, j.driver_phone);
  -- A truck that drove for us before: the same driver, unless another name is given.
  select b.* into tr from public.waybills b where upper(b.truck_no) = upper(w.truck_no) and b.id <> w.id and b.status <> 'Cancelled' and b.driver_name is not null
   order by b.created_at desc limit 1;
  if tr.id is not null and lower(coalesce(w.driver_name, tr.driver_name)) = lower(tr.driver_name) then
    w.driver_name := coalesce(w.driver_name, tr.driver_name); w.driver_phone := coalesce(w.driver_phone, tr.driver_phone); w.driver_id_no := coalesce(w.driver_id_no, tr.driver_id_no);
    w.transporter := coalesce(w.transporter, tr.transporter);
  end if;

  w.container_no := coalesce(w.container_no, c.container_no);
  w.seal_departure := coalesce(w.seal_departure, c.seal_no);
  w.container_size := coalesce(w.container_size, c.size_type, case when c.id is null then s.container_spec end);
  if w.items = '[]' and s.cargo_description is not null then
    -- Packages and weight are those of the whole file, so they only fit when it all goes on one truck.
    v_alone := (select count(*) from public.containers x where x.shipment_id = s.id and not x.archived) <= 1
       and (select count(*) from public.transport_jobs x where x.shipment_id = s.id and not x.archived and x.status <> 'Cancelled') <= 1
       and coalesce((select sum(m[1]::int) from regexp_matches(coalesce(s.container_spec, ''), '(\d{1,3})\s*[xX×]\s*(?:20|40|45)', 'g') m), 1) <= 1
       and not exists (select 1 from public.waybills b where b.shipment_id = s.id and b.id <> w.id and b.status <> 'Cancelled');
    w.items := jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('goods', s.cargo_description,
      'pkgs', case when v_alone then s.packages end, 'kg', case when v_alone then s.weight_kg end)));
  end if;
  w.officer_name := coalesce(w.officer_name, (select p.full_name from public.profiles p where p.id = s.assigned_officer_id));
  return w;
end $$;

create function private.waybill_number(w public.waybills)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_base text; v text; n int := 1;
begin
  select to_char(w.delivery_date, 'YYYYMMDD') || '-' || coalesce(nullif(trim(s.register_no), ''), regexp_replace(s.file_ref, '^CNX-', '')) into v_base from public.shipments s where s.id = w.shipment_id;
  if w.container_no is not null then v_base := v_base || '-' || right(regexp_replace(w.container_no, '\s', '', 'g'), 5); end if;
  v := v_base;
  while exists (select 1 from public.waybills b where b.waybill_no = v and b.id <> w.id) loop n := n + 1; v := v_base || '-' || n; end loop;
  return v;
end $$;

create function private.waybill_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_person boolean := public.current_profile_id() is not null;
begin
  -- One at a time per file, so that two waybills never get the same number.
  perform 1 from public.shipments s where s.id = new.shipment_id for no key update;
  if tg_op = 'INSERT' then
    if new.transport_job_id is not null and not exists (select 1 from public.transport_jobs j where j.id = new.transport_job_id and j.shipment_id = new.shipment_id) then
      raise exception 'That truck is not on this file';
    end if;
    new.status := 'Draft'; new.signed_doc_id := null;
    new := private.fill_waybill(new);
    new.waybill_no := private.waybill_number(new);
    return new;
  end if;

  new.job_ref := old.job_ref; new.shipment_id := old.shipment_id; new.transport_job_id := old.transport_job_id;
  if old.status = 'Cancelled' and v_person then raise exception 'This waybill is cancelled. Make a new one'; end if;
  if old.status = 'Signed' then
    if new.status = 'Draft' or new.status = 'Printed' then new.status := 'Signed'; end if;
    if v_person and not public.is_manager() and to_jsonb(new) - '{updated_at,updated_by}'::text[] <> to_jsonb(old) - '{updated_at,updated_by}'::text[] then
      raise exception 'This waybill is signed. Only a manager can still change it';
    end if;
  end if;
  if new.archived and not old.archived and v_person and not public.is_manager() then raise exception 'Only a manager can archive a waybill'; end if;
  if new.signed_doc_id is distinct from old.signed_doc_id and new.signed_doc_id is not null
     and not exists (select 1 from public.documents d where d.id = new.signed_doc_id and d.shipment_id = new.shipment_id and d.file_path is not null and not d.archived) then
    raise exception 'The signed copy must be a paper on this file';
  end if;
  -- Another driver was typed: the phone and licence of the one before do not stay.
  if old.driver_name is not null and new.driver_name is distinct from old.driver_name then
    if new.driver_phone is not distinct from old.driver_phone then new.driver_phone := null; end if;
    if new.driver_id_no is not distinct from old.driver_id_no then new.driver_id_no := null; end if;
  end if;
  -- Another truck was typed: its driver, when we know them.
  if new.truck_no is distinct from old.truck_no and new.truck_no is not null then
    if new.driver_name is not distinct from old.driver_name
       and exists (select 1 from public.waybills b where upper(b.truck_no) = upper(new.truck_no) and b.id <> new.id and b.status <> 'Cancelled' and b.driver_name is not null) then
      new.driver_name := null; new.driver_phone := null; new.driver_id_no := null;
    end if;
    new := private.fill_waybill(new);
  end if;
  -- The number follows the date and the container until the paper is printed.
  if old.status = 'Draft' and (new.delivery_date, new.container_no) is distinct from (old.delivery_date, old.container_no) then new.waybill_no := private.waybill_number(new);
  else new.waybill_no := old.waybill_no; end if;
  return new;
end $$;
create trigger a_set_row_meta before insert or update on public.waybills for each row execute function private.set_row_meta();
create trigger b_waybill_rules before insert or update on public.waybills for each row execute function private.waybill_rules();
create trigger z_write_audit after insert or update or delete on public.waybills for each row execute function private.write_audit();

-- "Fill in again": looks once more at the file, for example when the container was added later.
create function public.refill_waybill(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare w public.waybills;
begin
  if not public.can_work('papers') then raise exception 'You do not have permission to do that.'; end if;
  select * into w from public.waybills b where b.id = p_id and not b.archived for update;
  if w.id is null then raise exception 'This waybill is not there any more'; end if;
  if w.status not in ('Draft', 'Printed') then raise exception 'This waybill is %', lower(w.status); end if;
  w := private.fill_waybill(w);
  update public.waybills b set container_id = w.container_id, client = w.client, declaration_no = w.declaration_no, release_date = w.release_date, bl_no = w.bl_no, vessel = w.vessel,
    discharge_point = w.discharge_point, shipper = w.shipper, receiver = w.receiver, receiver_phone = w.receiver_phone, receiver_contact = w.receiver_contact, delivery_address = w.delivery_address,
    transporter = w.transporter, truck_no = w.truck_no, driver_name = w.driver_name, driver_id_no = w.driver_id_no, driver_phone = w.driver_phone, container_size = w.container_size,
    container_no = w.container_no, seal_departure = w.seal_departure, items = w.items, officer_name = w.officer_name where b.id = p_id;
end $$;
revoke execute on function public.refill_waybill(uuid) from public, anon;
grant execute on function public.refill_waybill(uuid) to authenticated;

-- ── The truck and its waybill go together ─────────────────────────────────
create function private.truck_waybill()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.archived or new.status = 'Cancelled' then
    update public.waybills w set status = 'Cancelled' where w.transport_job_id = new.id and w.status in ('Draft', 'Printed');
    return null;
  end if;
  if not exists (select 1 from public.waybills w where w.transport_job_id = new.id and w.status <> 'Cancelled' and not w.archived) then
    -- Trucks from before this rule get a waybill only when somebody asks for it.
    if tg_op = 'INSERT' then
      insert into public.waybills (shipment_id, transport_job_id, waybill_no, delivery_date)
      values (new.shipment_id, new.id, '', coalesce(new.delivered_at, new.pickup_at, now())::date);
    end if;
  elsif tg_op = 'UPDATE' then
    -- What still reads as it did on the truck follows the truck; what was typed over stays.
    update public.waybills w set
        transporter = case when w.transporter is not distinct from old.transporter then new.transporter else w.transporter end,
        truck_no = case when w.truck_no is not distinct from old.truck_no then new.truck_no else w.truck_no end,
        driver_name = case when w.driver_name is not distinct from old.driver_name then new.driver_name else w.driver_name end,
        driver_phone = case when w.driver_phone is not distinct from old.driver_phone then new.driver_phone else w.driver_phone end,
        delivery_address = case when w.delivery_address is not distinct from old.delivery_address then new.delivery_address else w.delivery_address end,
        delivery_date = case when new.status = 'Delivered' and new.delivered_at is distinct from old.delivered_at then new.delivered_at::date else w.delivery_date end
     where w.transport_job_id = new.id and w.status in ('Draft', 'Printed')
       and (new.transporter, new.truck_no, new.driver_name, new.driver_phone, new.delivery_address, new.delivered_at)
           is distinct from (old.transporter, old.truck_no, old.driver_name, old.driver_phone, old.delivery_address, old.delivered_at);
  end if;
  -- The photo of the signed waybill is in: done.
  if new.status = 'Delivered' and new.pod_doc_id is not null then
    update public.waybills w set status = 'Signed', signed_doc_id = new.pod_doc_id
     where w.transport_job_id = new.id and w.status in ('Draft', 'Printed')
       and exists (select 1 from public.documents d where d.id = new.pod_doc_id and d.shipment_id = new.shipment_id and d.file_path is not null and not d.archived);
  end if;
  return null;
end $$;
create trigger p_truck_waybill after insert or update on public.transport_jobs for each row execute function private.truck_waybill();
