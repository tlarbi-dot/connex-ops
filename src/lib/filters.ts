import { stageNo } from './constants';
import { completedOn } from './metrics';
import { isWorking, type Facts } from './facts';
import { groupOf } from './regime';
import { days, evaluate, type Targets } from './sla';

export interface ListParams { view?: string; group?: string; q?: string; status?: string; service?: string; customer?: string; line?: string; officer?: string; next?: string; sla?: string; month?: string }

export const VIEWS = [
  { k: 'mine', label: 'My files' },
  { k: 'open', label: 'All open' },
  { k: 'arriving', label: 'Arriving soon' },
  { k: 'late', label: 'Late or at risk' },
  { k: 'overdue', label: 'Overdue actions' },
  { k: 'port', label: 'Containers in port' },
  { k: 'blocked', label: 'Waiting on someone' },
  { k: 'unassigned', label: 'No officer or desk lead' },
  { k: 'invoice', label: 'To invoice' },
  { k: 'invoiced', label: 'Invoiced, to close' },
  { k: 'closed', label: 'Closed' },
  { k: 'all', label: 'Everything' },
];

export const arrivingSoon = (s: Facts, cfg: Targets, now = Date.now()) =>
  isWorking(s) && !s.ata && !s.cleared_on && !!s.eta && days(now, s.eta) <= cfg.arrivalWindowDays && days(now, s.eta) > -2;
export const toInvoice = (s: Facts) => isWorking(s)
  && stageNo(s.status) >= stageNo(s.service_type === 'Import' || s.service_type === 'Export' ? 'Released' : 'Delivered');

export function inView(s: Facts, view: string, cfg: Targets, me: string, now = Date.now()): boolean {
  switch (view) {
    case 'mine': return isWorking(s) && (s.assigned_officer_id === me || s.next_action_owner_id === me);
    case 'arriving': return arrivingSoon(s, cfg, now);
    case 'late': return evaluate(s, cfg, now).length > 0;
    case 'overdue': return isWorking(s) && !!s.next_action_due && Date.parse(s.next_action_due) < now;
    case 'port': return isWorking(s) && s.containers_in_port > 0;
    case 'blocked': return isWorking(s) && !!s.waiting_on;
    case 'unassigned': return isWorking(s) && (!s.assigned_officer_id || !s.desk_lead_id);
    case 'invoice': return toInvoice(s);
    case 'invoiced': return s.status === 'Invoiced';
    case 'closed': return s.status === 'Closed';
    case 'all': return true;
    default: return isWorking(s);
  }
}

/** The files on the Status board: the open ones, then the invoiced ones that wait to be closed. */
export function boardFiles(all: Facts[], b: { customer?: string; late?: boolean; mine?: boolean }, cfg: Targets, me: string): Facts[] {
  const open = all.filter((s) => s.status !== 'Closed');
  return [...applyFilters(open, { view: b.mine ? 'mine' : 'open', customer: b.customer, sla: b.late ? 'bad' : '' }, cfg, me),
    ...(b.mine || b.late ? [] : applyFilters(open, { view: 'invoiced', customer: b.customer }, cfg, me))];
}

const compact = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');

export function applyFilters(rows: Facts[], p: ListParams, cfg: Targets, me: string, now = Date.now()): Facts[] {
  const q = compact(p.q ?? '');
  const out = rows.filter((s) =>
    inView(s, p.view || 'open', cfg, me, now)
    && (!q || [s.file_ref, s.register_no, s.bl_or_awb_no, s.declaration_no, s.customer_name, s.vessel_or_flight, s.cargo_description, s.shipper, s.container_spec, ...(s.container_nos ?? [])].some((v) => v && compact(v).includes(q)))
    && (!p.group || groupOf(s) === p.group)
    && (!p.status || s.status === p.status) && (!p.service || s.service_type === p.service)
    && (!p.customer || s.customer_id === p.customer) && (!p.line || s.shipping_line_or_airline === p.line)
    && (!p.officer || (p.officer === 'none' ? !s.assigned_officer_id : s.assigned_officer_id === p.officer))
    && (!p.month || (p.month === 'open' ? !completedOn(s) : completedOn(s)?.slice(0, 7) === p.month))
    && (!p.next || s.next_action_owner_id === p.next));
  const scored = out.map((s) => ({ s, f: evaluate(s, cfg, now) })).filter(({ f }) =>
    !p.sla || (p.sla === 'bad' ? f.some((x) => x.severity === 'bad') : p.sla === 'warn' ? f.length > 0 && f.every((x) => x.severity === 'warn') : f.length === 0));
  if (p.view === 'arriving') return scored.map((x) => x.s).sort((a, b) => (a.eta ?? '').localeCompare(b.eta ?? ''));
  const rank = (f: { severity: string; days: number }[]) => (f[0]?.severity === 'bad' ? 2e4 : f.length ? 1e4 : 0) + (f[0]?.days ?? 0);
  return scored.sort((a, b) => rank(b.f) - rank(a.f) || b.s.file_ref.localeCompare(a.s.file_ref)).map((x) => x.s);
}
