import type { Facts } from './facts';
import { isWorking } from './facts';

/** Service targets from Settings (sla_targets and the thresholds). */
export interface Targets {
  boeHours: number; clearanceHours: number; arrivalToClearDays: number; permitDays: number; invoiceHours: number; deliveredInvoiceDays: number; idleDays: number;
  arrivalWindowDays: number; defaultFreeDays: number; onTimePct: number;
  freeAmber: number; freeRed: number; payAmber: number; payRed: number; actionRed: number;
}
export function targets(settings: Record<string, unknown>): Targets {
  const num = (key: string, field: string, fallback: number) => {
    const v = Number((settings[key] as Record<string, unknown> | undefined)?.[field]);
    return Number.isFinite(v) ? v : fallback;
  };
  const t = (f: string, d: number) => num('sla_targets', f, d);
  return {
    boeHours: t('boe_hours', 72), clearanceHours: t('clearance_hours', 48), arrivalToClearDays: t('arrival_to_clear_days', 7), permitDays: t('permit_days', 5),
    invoiceHours: t('invoice_hours', 24), deliveredInvoiceDays: Number(settings['invoicing_days_after_delivery'] ?? 2), idleDays: t('idle_days', 5), arrivalWindowDays: t('arrival_window_days', 7), defaultFreeDays: t('default_free_days', 14), onTimePct: t('on_time_pct', 95),
    freeAmber: num('thresholds.free_time', 'amber_days', 3), freeRed: num('thresholds.free_time', 'red_days', 1),
    payAmber: num('thresholds.payment_deadline', 'amber_hours', 48), payRed: num('thresholds.payment_deadline', 'red_hours', 24),
    actionRed: num('thresholds.next_action', 'red_hours', 24),
  };
}

export type Severity = 'bad' | 'warn';
export interface Flag { key: string; severity: Severity; label: string; problem: string; waitingOn?: string; days: number }

const DAY = 86_400_000;
export const ms = (v: string | null | undefined) => (v ? Date.parse(v) : NaN);
export const days = (a: string | number | null | undefined, b: string | number | null | undefined) =>
  ((typeof b === 'number' ? b : ms(b)) - (typeof a === 'number' ? a : ms(a))) / DAY;
const n = (x: number, one: string) => `${x} ${one}${x === 1 ? '' : 's'}`;

/** Days of free time left: from the containers in port, else arrival + agreed free days. Null when nothing is running. */
export function freeDaysLeft(s: Facts, cfg: Targets, now = Date.now()): number | null {
  if (s.cleared_on || !['Import', 'Export'].includes(s.service_type)) return null;
  if (s.containers > 0) return s.earliest_free_time_end ? Math.ceil(days(now, s.earliest_free_time_end)) : null;
  return s.ata && s.service_type === 'Import' && s.mode !== 'Air' && s.mode !== 'Road' ? Math.ceil((s.free_days ?? cfg.defaultFreeDays) - days(s.ata, now)) : null;
}

/** Every problem on one file, worst first. Invoiced and closed files raise none. */
export function evaluate(s: Facts, cfg: Targets, now = Date.now()): Flag[] {
  if (!isWorking(s)) return [];
  const out: Flag[] = [];
  const add = (key: string, severity: Severity, label: string, problem: string, d: number, waitingOn?: string) => out.push({ key, severity, label, problem, days: d, waitingOn });
  const isImport = s.service_type === 'Import';

  if (s.boe_submitted_on && !s.boe_assessed_on && !s.cleared_on) {
    const d = days(s.boe_submitted_on, now), h = d * 24;
    if (h > cfg.boeHours) add('boe', 'bad', 'BOE late', `BOE ${s.boe_status && s.boe_status !== 'Submitted' ? `in ${s.boe_status.toLowerCase()} ` : 'submitted '}${n(Math.floor(d), 'day')} ago, not assessed (target ${cfg.boeHours} h).`, d, 'Customs');
    else if (h > cfg.boeHours * 0.7) add('boe', 'warn', 'BOE due', `BOE assessment due within ${Math.max(1, Math.round(cfg.boeHours - h))} h.`, d, 'Customs');
  }

  if (!s.cleared_on && (s.permit_status === 'Query' || s.permit_status === 'Rejected'))
    add('permit', 'bad', s.permit_status === 'Query' ? 'Permit query' : 'Permit rejected', `The permit application ${s.permit_status === 'Query' ? 'has a query' : 'was rejected'}.`, s.permits_applied_on ? days(s.permits_applied_on, now) : 0, 'Regulatory agency');
  else if (s.permits_applied_on && !s.permits_approved_on && s.permit_status !== 'N/A' && !s.cleared_on && !s.boe_assessed_on) {
    const d = days(s.permits_applied_on, now);
    if (d > cfg.permitDays) add('permit', 'warn', 'Permit slow', `Permits pending ${n(Math.floor(d), 'day')} (target ${cfg.permitDays}).`, d, 'Regulatory agency');
  }

  if (s.ata && !s.cleared_on && isImport) {
    const d = days(s.ata, now);
    if (d > cfg.arrivalToClearDays) add('clear', 'bad', 'Clearance late', `Arrived ${n(Math.floor(d), 'day')} ago, not cleared (target ${cfg.arrivalToClearDays} days).`, d);
    else if (d > cfg.arrivalToClearDays * 0.6) add('clear', 'warn', 'Clear soon', `Arrived ${n(Math.floor(d), 'day')} ago. Clear within ${n(Math.max(1, Math.ceil(cfg.arrivalToClearDays - d)), 'day')}.`, d);
  } else if (!s.ata && !s.cleared_on && s.eta && isImport && days(s.eta, now) > 2) {
    const d = days(s.eta, now);
    add('ata', 'warn', 'ATA missing', `ETA was ${n(Math.floor(d), 'day')} ago but no arrival date is entered, so demurrage cannot be tracked.`, d, 'Shipping line');
  }
  const left = freeDaysLeft(s, cfg, now);
  if (left !== null) {
    if (left < 0) add('demurrage', 'bad', `On demurrage ${n(-left, 'day')}`, `Free time ended ${n(-left, 'day')} ago.`, 100 - left);
    else if (left <= cfg.freeAmber) add('demurrage', left <= cfg.freeRed ? 'bad' : 'warn', `${n(left, 'free day')} left`, `Free time ends in ${n(left, 'day')}.`, 50 - left);
  }

  if (!s.ata && s.eta && isImport && !s.boe_submitted_on) {
    const d = days(now, s.eta);
    if (d > -1 && d <= cfg.arrivalWindowDays) add('ready', 'warn', 'Not ready', `Arrives ${d <= 0 ? 'today' : `in ${n(Math.ceil(d), 'day')}`}, BOE not submitted.`, 0, 'Internal');
  }

  const doneOn = s.cleared_on ?? (s.service_type === 'Import' || s.service_type === 'Export' ? null : s.delivered_at);
  if (doneOn && !s.invoiced_at) {
    const d = days(doneOn, now), h = d * 24, allowed = s.cleared_on ? cfg.invoiceHours : cfg.deliveredInvoiceDays * 24;
    if (h > allowed + 24) add('invoice', h > allowed * 3 + 24 ? 'bad' : 'warn', 'Not invoiced', `${s.cleared_on ? 'Cleared' : 'Delivered'} ${n(Math.floor(d), 'day')} ago, invoice not raised (target ${allowed} h).`, d, 'Accounts');
  }

  if (s.earliest_payment_deadline) {
    const h = (ms(s.earliest_payment_deadline) - now) / 3.6e6;
    if (h <= cfg.payAmber) add('payment', h <= cfg.payRed ? 'bad' : 'warn', h < 0 ? 'Payment overdue' : 'Payment due', h < 0 ? `A payment is ${n(Math.max(1, Math.round(-h / 24)), 'day')} past its deadline.` : `A payment is due within ${n(Math.max(1, Math.round(h)), 'hour')}.`, h < 0 ? -h / 24 : 0, 'Accounts');
  }
  if (s.next_action_due && ms(s.next_action_due) < now) {
    const h = (now - ms(s.next_action_due)) / 3.6e6;
    add('action', h > cfg.actionRed ? 'bad' : 'warn', 'Next action late', `“${s.next_action ?? 'Next action'}” was due ${h < 48 ? `${n(Math.max(1, Math.round(h)), 'hour')}` : n(Math.round(h / 24), 'day')} ago.`, h / 24, s.next_action_owner_name ?? undefined);
  }
  if (s.waiting_on) add('blocked', 'warn', 'Waiting', s.blocked_reason || `Waiting on ${s.waiting_on.toLowerCase()}.`, s.blocked_at ? days(s.blocked_at, now) : 0, s.waiting_on);

  const idle = days(s.last_activity_at, now);
  if (idle > cfg.idleDays && !out.some((f) => f.severity === 'bad')) add('idle', 'warn', `Idle ${Math.floor(idle)} d`, `No activity for ${n(Math.floor(idle), 'day')}.`, idle);

  return out.sort((a, b) => (a.severity === b.severity ? b.days - a.days : a.severity === 'bad' ? -1 : 1));
}

export function worst(flags: Flag[]): { cls: 'ok' | 'warn' | 'bad'; text: string } {
  if (flags.some((f) => f.severity === 'bad')) return { cls: 'bad', text: '✕ Late' };
  if (flags.length) return { cls: 'warn', text: '! At risk' };
  return { cls: 'ok', text: '✓ On track' };
}

export interface Alert { s: Facts; flags: Flag[]; top: Flag }
/** Files with a problem, worst first. */
export function alerts(rows: Facts[], cfg: Targets, now = Date.now()): Alert[] {
  return rows.map((s) => ({ s, flags: evaluate(s, cfg, now) })).filter((x) => x.flags.length)
    .map((x) => ({ ...x, top: x.flags[0]! }))
    .sort((a, b) => (a.top.severity === b.top.severity ? b.top.days - a.top.days : a.top.severity === 'bad' ? -1 : 1));
}
