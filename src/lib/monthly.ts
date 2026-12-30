import type { Facts } from './facts';
import { avgGap, fileDate, onTimeClearance, sum, type Convert } from './metrics';
import type { Targets } from './sla';

const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** '2026-12' → 'December 2026' */
export const monthName = (key: string, year = true) => `${LONG[Number(key.slice(5, 7)) - 1]}${year ? ` ${key.slice(0, 4)}` : ''}`;
/** The month `n` before (or after) this one. */
export const shiftMonth = (key: string, n: number) => new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
/** Every month from the first file until today, newest first. A date in the future does not add months. */
export function monthsOf(rows: Facts[], today: string): string[] {
  const now = today.slice(0, 7);
  let first = now;
  for (const s of rows) { const k = fileDate(s).slice(0, 7); if (k < first) first = k; }
  const out: string[] = [];
  for (let k = now; k >= first && out.length < 120; k = shiftMonth(k, -1)) out.push(k);
  return out;
}

export interface Month {
  files: Facts[]; cleared: Facts[]; delivered: number; invoiced: number; teu: number; revenue: number; cost: number; profit: number;
  /** Net profit as a part of revenue, in %. Null without revenue. */ margin: number | null;
  customers: number; onTime: { ok: number; n: number; pct: number | null }; arrivalToClear: { avg: number | null; n: number }; clearToInvoice: { avg: number | null; n: number };
  noPrice: number; /** A price but no cost: these files make the margin look too good. */ noCost: number; actualCost: number;
}
/**
 * One month. Files, TEU and money: files that came in that month (the same rule as Finance).
 * Cleared, delivered, invoiced and the speed: what was done in that month, whenever the file came in.
 * `day` = only up to this day of the month, to compare an unfinished month fairly.
 */
export function monthStats(rows: Facts[], key: string, conv: Convert, cfg: Targets, hasActual: (s: Facts) => boolean = () => false, day = 31): Month {
  const last = `${key}-${String(day).padStart(2, '0')}`;
  const inside = (d: string | null | undefined) => !!d && d.slice(0, 7) === key && d.slice(0, 10) <= last;
  const files = rows.filter((s) => inside(fileDate(s))), cleared = rows.filter((s) => inside(s.cleared_on)), inv = rows.filter((s) => inside(s.invoiced_at));
  const revenue = sum(files, (s) => conv(s.revenue, s.currency, s.fx_rate)), cost = sum(files, (s) => conv(s.cost, s.currency, s.fx_rate));
  return {
    files, cleared, delivered: rows.filter((s) => inside(s.delivered_at)).length, invoiced: inv.length, teu: sum(files, (s) => s.teu),
    revenue, cost, profit: revenue - cost, margin: revenue ? ((revenue - cost) / revenue) * 100 : null,
    customers: new Set(files.map((s) => s.customer_id)).size,
    onTime: onTimeClearance(cleared, cfg), arrivalToClear: avgGap(cleared, 'ata', 'cleared_on'), clearToInvoice: avgGap(inv, 'cleared_on', 'invoiced_at'),
    noPrice: files.filter((s) => !s.revenue).length, noCost: files.filter((s) => s.revenue && !s.cost).length, actualCost: files.filter(hasActual).length,
  };
}

/** The same month for each customer that had a file come in or cleared. Highest revenue first. */
export function byCustomer(rows: Facts[], stats: (r: Facts[]) => Month) {
  const m = new Map<string, Facts[]>();
  for (const s of rows) { const l = m.get(s.customer_id); if (l) l.push(s); else m.set(s.customer_id, [s]); }
  return [...m].map(([id, l]) => ({ id, name: l[0]!.customer_name, ...stats(l) })).filter((c) => c.files.length || c.cleared.length)
    .sort((a, b) => b.revenue - a.revenue || b.files.length - a.files.length || a.name.localeCompare(b.name));
}

/** Growth in %, null when there was nothing to compare with. */
export const growth = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : null);
/** Short amounts for above a column: $1.2M, $45k. */
export function shortMoney(v: number, cur: string) {
  const a = Math.abs(v), sym = cur === 'USD' ? '$' : 'GH₵';
  return `${v < 0 ? '−' : ''}${sym}${a >= 999_500 ? `${(a / 1e6).toFixed(1)}M` : a >= 1000 ? `${Math.round(a / 1000)}k` : Math.round(a)}`;
}
