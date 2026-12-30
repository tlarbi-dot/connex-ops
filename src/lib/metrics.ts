import type { Facts } from './facts';
import { days, ms, type Targets } from './sla';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
type DateKey = { [K in keyof Facts]: Facts[K] extends string | null ? K : never }[keyof Facts];

/** The date a file belongs to in the reports: pre-alert, else opened. */
export const fileDate = (s: Facts) => s.pre_alert_on ?? s.opened_on ?? s.created_at.slice(0, 10);
type Dated = Pick<Facts, 'operation_date' | 'cleared_on' | 'delivered_at' | 'invoiced_at' | 'invoice_sent_on' | 'closed_at' | 'status' | 'pre_alert_on' | 'opened_on' | 'created_at'>;
/**
 * The day a file is counted as finished: its operation date, else the day it was cleared (files without
 * customs clearance: delivered, else invoiced). Never before the file came in. Null = not finished: the file moves on to the next month.
 */
export function completedOn(s: Dated): string | null {
  const d = s.operation_date ?? s.cleared_on ?? s.delivered_at ?? (s.status === 'Invoiced' || s.status === 'Closed' ? s.invoiced_at ?? s.invoice_sent_on ?? s.closed_at : null);
  const from = s.pre_alert_on ?? s.opened_on ?? s.created_at.slice(0, 10);
  return d === null ? null : d.slice(0, 10) < from ? from : d.slice(0, 10);
}
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Average days between two dates across files. Impossible gaps (negative or over 120 days) are left out. */
export function avgGap(rows: Facts[], a: DateKey, b: DateKey) {
  const xs = rows.map((r) => days(r[a] as string | null, r[b] as string | null)).filter((d) => d >= 0 && d < 120);
  return { avg: avg(xs), n: xs.length };
}

/** The clearance clock starts when the trucks are received (else requested), as in the register. */
export const clearanceStart = (s: Facts) => s.trucks_received_on ?? s.trucks_requested_on;
/** Hours from trucks to clearance; null when it cannot be measured. */
export function clearanceHours(s: Facts): number | null {
  const h = days(clearanceStart(s), s.cleared_on) * 24;
  return h >= -24 && h <= 24 * 120 ? h : null;
}
export function onTimeClearance(rows: Facts[], cfg: Targets) {
  const measured = rows.map(clearanceHours).filter((h) => h !== null);
  const okN = measured.filter((h) => h <= cfg.clearanceHours).length;
  return { ok: okN, n: measured.length, pct: measured.length ? (okN / measured.length) * 100 : null };
}

export function lastMonths(count: number, now = new Date()) {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1 - i), 1));
    return { key: d.toISOString().slice(0, 7), label: MON[d.getUTCMonth()]! };
  });
}

/** GHS for 1 unit of each currency, from Settings. */
export const ratesOf = (settings: Record<string, unknown>) => ({ ...(settings['fx_to_ghs'] as Record<string, number> | undefined), GHS: 1 }) as Record<string, number>;

/** Converts between currencies. `fx` is the rate kept on the record (GHS per unit); without it, and for the target currency, the rates in Settings are used. */
export type Convert = (v: number | null | undefined, from: string, fx?: number | null) => number;
export function converter(settings: Record<string, unknown>, to: string): Convert {
  const fx = (settings['fx_to_ghs'] as Record<string, number> | undefined) ?? {};
  const rate = (c: string) => (c === 'GHS' ? 1 : fx[c] || 1);
  return (v, from, own) => (from === to ? v ?? 0 : ((v ?? 0) * (own || rate(from))) / rate(to));
}

export function byMonth(rows: Facts[], months: { key: string; label: string }[], conv: Convert) {
  const m = new Map(months.map((x) => [x.key, { files: 0, teu: 0, revenue: 0, cost: 0 }]));
  for (const r of rows) {
    const b = m.get(fileDate(r).slice(0, 7));
    if (!b) continue;
    b.files++; b.teu += r.teu; b.revenue += conv(r.revenue, r.currency, r.fx_rate); b.cost += conv(r.cost, r.currency, r.fx_rate);
  }
  return months.map((x) => ({ ...x, ...m.get(x.key)! }));
}

export const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
export const within = (v: string | null | undefined, from: number, to: number) => { const t = ms(v); return t >= from && t <= to; };
