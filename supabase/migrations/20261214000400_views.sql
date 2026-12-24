-- CONNEX ERP · 4/6 · Views
-- security_invoker = true: the reader's own row-level security applies.

-- Live container clocks (demurrage / detention counted to today while still running).
create view public.container_status with (security_invoker = true) as
select
  c.*,
  s.file_ref,
  case when c.gated_out_at is null and c.free_time_end is not null
       then c.free_time_end - current_date end                        as free_days_left,
  case when c.free_time_end is null then null
       else greatest(0, coalesce((c.gated_out_at at time zone 'UTC')::date, current_date) - c.free_time_end)
  end                                                                  as demurrage_days_to_date,
  case when c.empty_return_due is null or c.gated_out_at is null then null
       else greatest(0, coalesce((c.empty_returned_at at time zone 'UTC')::date, current_date) - c.empty_return_due)
  end                                                                  as detention_days_to_date
from public.containers c
join public.shipments s on s.id = c.shipment_id
where not c.archived;

-- One row per open file: the manager's overview.
create view public.open_shipments_overview with (security_invoker = true) as
with thresholds as (
  select
    coalesce((public.setting('thresholds.free_time') ->> 'amber_days')::int, 3)          as ft_amber,
    coalesce((public.setting('thresholds.free_time') ->> 'red_days')::int, 1)            as ft_red,
    coalesce((public.setting('thresholds.payment_deadline') ->> 'amber_hours')::int, 48) as pay_amber,
    coalesce((public.setting('thresholds.payment_deadline') ->> 'red_hours')::int, 24)   as pay_red
),
cont as (
  select shipment_id,
         count(*)                                         as containers,
         count(*) filter (where gated_out_at is null)     as containers_in_port,
         min(free_time_end) filter (where gated_out_at is null) as earliest_free_time_end
    from public.containers
   where not archived
   group by shipment_id
),
pay as (
  select shipment_id,
         count(*)                                          as open_payment_requests,
         count(*) filter (where priority = 'Critical')      as critical_payment_requests,
         min(deadline)                                     as earliest_payment_deadline,
         jsonb_agg(jsonb_build_object(
           'id', id, 'payee', payee, 'payee_type', payee_type, 'amount', amount,
           'currency', currency, 'deadline', deadline, 'priority', priority, 'status', status)
           order by deadline nulls last)                   as payment_requests
    from public.payment_requests
   where not archived and status in ('Draft', 'Submitted', 'Approved')
   group by shipment_id
),
pay_totals as (
  select shipment_id, jsonb_object_agg(currency, total) as open_payment_amounts
    from (select shipment_id, currency, sum(amount) as total
            from public.payment_requests
           where not archived and status in ('Draft', 'Submitted', 'Approved')
           group by shipment_id, currency) x
   group by shipment_id
)
select
  s.id, s.file_ref, s.service_type, s.mode, s.status,
  public.status_stage(s.status)            as stage,
  s.customer_id, cu.name                   as customer_name, cu.risk_rating,
  s.bl_or_awb_no, s.declaration_no, s.vessel_or_flight, s.eta, s.ata,
  s.assigned_officer_id, o.full_name       as assigned_officer_name,
  s.desk_lead_id, dl.full_name             as desk_lead_name,
  s.next_action, s.next_action_owner_id, na.full_name as next_action_owner_name, s.next_action_due,
  (s.next_action_due < now())              as next_action_overdue,
  s.delay_reason,
  s.currency, s.quoted_amount, s.estimated_cost, s.actual_cost, s.invoiced_amount, s.margin,
  coalesce(cont.containers, 0)             as containers,
  coalesce(cont.containers_in_port, 0)     as containers_in_port,
  cont.earliest_free_time_end,
  cont.earliest_free_time_end - current_date as free_days_left,
  case when cont.earliest_free_time_end is null then null
       when cont.earliest_free_time_end - current_date <= t.ft_red   then 'Red'
       when cont.earliest_free_time_end - current_date <= t.ft_amber then 'Amber'
       else 'Green' end                    as free_time_rag,
  coalesce(pay.open_payment_requests, 0)   as open_payment_requests,
  coalesce(pay.critical_payment_requests, 0) as critical_payment_requests,
  coalesce(pt.open_payment_amounts, '{}'::jsonb) as open_payment_amounts,
  pay.earliest_payment_deadline,
  case when pay.earliest_payment_deadline is null then null
       when pay.earliest_payment_deadline <= now() + make_interval(hours => t.pay_red)   then 'Red'
       when pay.earliest_payment_deadline <= now() + make_interval(hours => t.pay_amber) then 'Amber'
       else 'Green' end                    as payment_rag,
  coalesce(pay.payment_requests, '[]'::jsonb) as payment_requests,
  s.created_at, s.updated_at
from public.shipments s
cross join thresholds t
join public.customers cu      on cu.id = s.customer_id
left join public.profiles o   on o.id  = s.assigned_officer_id
left join public.profiles dl  on dl.id = s.desk_lead_id
left join public.profiles na  on na.id = s.next_action_owner_id
left join cont                on cont.shipment_id = s.id
left join pay                 on pay.shipment_id = s.id
left join pay_totals pt       on pt.shipment_id = s.id
where not s.archived and s.status <> 'Closed';

comment on view public.open_shipments_overview is
  'Open files with the earliest free-time end of containers still in port and all open payment requests (Draft / Submitted / Approved).';
