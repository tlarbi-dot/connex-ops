import type { Facts } from './facts';
import { avgGap, completedOn, fileDate, onTimeClearance, sum, type Convert } from './metrics';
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
/** `done`: a file counts in the month it was finished (its operation date). `in`: in the month it came in, as on Finance. */
export type Basis = 'done' | 'in';
/**
 * One month. Files, TEU and money: files that belong to that month (see Basis).
 * Cleared, delivered, invoiced and the speed: what was done in that month, whenever the file came in.
 * `day` = only up to this day of the month, to compare an unfinished month fairly.
 */
export function monthStats(rows: Facts[], key: string, conv: Convert, cfg: Targets, hasActual: (s: Facts) => boolean = () => false, day = 31, by: Basis = 'in'): Month {
  const last = `${key}-${String(day).padStart(2, '0')}`;
  const inside = (d: string | null | undefined) => !!d && d.slice(0, 7) === key && d.slice(0, 10) <= last;
  const files = rows.filter((s) => inside(by === 'done' ? completedOn(s) : fileDate(s))), cleared = rows.filter((s) => inside(s.cleared_on)), inv = rows.filter((s) => inside(s.invoiced_at));
  const revenue = sum(files, (s) => conv(s.revenue, s.currency, s.fx_rate)), cost = sum(files, (s) => conv(s.cost, s.currency, s.fx_rate));
  return {
    files, cleared, delivered: rows.filter((s) => inside(s.delivered_at)).length, invoiced: inv.length, teu: sum(files, (s) => s.teu),
    revenue, cost, profit: revenue - cost, margin: revenue ? ((revenue - cost) / revenue) * 100 : null,
    customers: new Set(files.map((s) => s.customer_id)).size,
    onTime: onTimeClearance(cleared, cfg), arrivalToClear: avgGap(cleared, 'ata', 'cleared_on'), clearToInvoice: avgGap(inv, 'cleared_on', 'invoiced_at'),
    noPrice: files.filter((s) => !s.revenue).length, noCost: files.filter((s) => s.revenue && !s.cost).length, actualCost: files.filter(hasActual).length,
  };
}

/** What a file is worth: what was invoiced, else quoted. */
export const worth = (rows: Facts[], conv: Convert) => ({ files: rows.length, teu: sum(rows, (s) => s.teu), revenue: sum(rows, (s) => conv(s.revenue, s.currency, s.fx_rate)) });
const average = (xs: ReturnType<typeof worth>[]) => { const n = xs.length || 1; return { files: Math.round(sum(xs, (x) => x.files) / n), teu: Math.round(sum(xs, (x) => x.teu) / n), revenue: sum(xs, (x) => x.revenue) / n }; };

/**
 * The files on the desk in a month: those still open from before and those that came in.
 * Each is either finished in the month or moves on to the next one, so the two sides always add up.
 */
export function movement(rows: Facts[], key: string) {
  const forward: Facts[] = [], cameIn: Facts[] = [], done: Facts[] = [], movesOn: Facts[] = [];
  for (const s of rows) {
    const from = fileDate(s).slice(0, 7), end = completedOn(s)?.slice(0, 7);
    if (from > key || (end && end < key)) continue;
    (from === key ? cameIn : forward).push(s);
    (end === key ? done : movesOn).push(s);
  }
  return { forward, cameIn, worked: [...forward, ...cameIn], done, movesOn, invoiced: rows.filter((s) => s.invoiced_at?.slice(0, 7) === key) };
}

/** What waits for the month after `key`: files that move on, new files as in the last three full months, and finished files still to be invoiced. */
export function outlook(rows: Facts[], key: string, today: string, conv: Convert) {
  const next = shiftMonth(key, 1), { movesOn } = movement(rows, key), first = monthsOf(rows, today).at(-1)!;
  const past: string[] = [];
  for (let k = key === today.slice(0, 7) ? shiftMonth(key, -1) : key; k >= first && past.length < 3; k = shiftMonth(k, -1)) past.push(k);
  const fresh = average(past.map((k) => worth(rows.filter((s) => fileDate(s).slice(0, 7) === k), conv))), moving = worth(movesOn, conv);
  return {
    movesOn, moving, fresh, months: past.length, noPrice: movesOn.filter((s) => !s.revenue).length,
    total: { files: moving.files + fresh.files, teu: moving.teu + fresh.teu, revenue: moving.revenue + fresh.revenue },
    arriving: movesOn.filter((s) => !s.ata && s.eta?.slice(0, 7) === next),
    toInvoice: rows.filter((s) => { const end = completedOn(s)?.slice(0, 7); return !!end && end <= key && (s.invoiced_at ? s.invoiced_at.slice(0, 7) > key : s.status !== 'Invoiced' && s.status !== 'Closed'); }),
  };
}

/** The same month for each customer that had a file come in or cleared. Highest revenue first. */
export function byCustomer(rows: Facts[], stats: (r: Facts[]) => Month, also?: (r: Facts[]) => boolean) {
  const m = new Map<string, Facts[]>();
  for (const s of rows) { const l = m.get(s.customer_id); if (l) l.push(s); else m.set(s.customer_id, [s]); }
  return [...m].map(([id, l]) => ({ id, name: l[0]!.customer_name, rows: l, ...stats(l) })).filter((c) => c.files.length || c.cleared.length || also?.(c.rows))
    .sort((a, b) => b.revenue - a.revenue || b.files.length - a.files.length || a.name.localeCompare(b.name));
}

/** Growth in %, null when there was nothing to compare with. */
export const growth = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : null);
/** Short amounts for above a column: $1.2M, $45k. */
export function shortMoney(v: number, cur: string) {
  const a = Math.abs(v), sym = cur === 'USD' ? '$' : 'GH₵';
  return `${v < 0 ? '−' : ''}${sym}${a >= 999_500 ? `${(a / 1e6).toFixed(1)}M` : a >= 1000 ? `${Math.round(a / 1000)}k` : Math.round(a)}`;
}
