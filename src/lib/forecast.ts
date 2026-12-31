import type { CostState } from './ledger';
import type { Stage } from './constants';
import type { Levels } from './demurrage';

/**
 * The cash flow forecast: what must be paid, and when, to get the open files done.
 *   Estimate per file = (rate 20ft × number of 20ft + rate 40ft × number of 40ft + flat rate) × exchange rate + % of the CIF value.
 *   Pay by = ETA + the timing of the charge (−7 = a week before the ship arrives).
 * A charge that is booked on the file replaces its estimate: then only what is still unpaid counts.
 */
export interface Charge { name: string; r20: number; r40: number; flat: number; pct: number; currency: string; days: number; payee: string; imports: boolean; exports: boolean }
interface Fixed { name: string; days: number; payee: string; imports: boolean; exports: boolean; /** The cost lines of a file that are this charge. */ costs: string[]; /** Costs booked under Others with this word are this charge. */ word?: RegExp }
const f = (name: string, payee: string, imports: boolean, exports: boolean, costs: string[] = [], word?: RegExp): Fixed => ({ name, days: -7, payee, imports, exports, costs, word });
export const CHARGES: Fixed[] = [
  f('Shipping Line Charges', 'Shipping Line', true, true, ['Shipping line']), f('Terminal Charges', 'Terminal Operator', true, true, ['Terminal', 'Port charges']),
  f('EPA', 'EPA', true, false, ['EPA fee']), f('FDA', 'FDA', true, false, [], /\bFDA\b/i), f('ADP', 'ADP', true, false, [], /\bADP\b/i), f('Testing Fee', 'Testing Lab / GSA', true, false, ['GSA fee']),
  f('COC', 'COC Agent', true, false, ['COC']), f('Phyto', 'PPRSD / MoFA', false, true, ['Phyto fee']), f('COO', 'Chamber / Agent', false, true, [], /\bCOO\b|certificate of origin/i),
  f('Other / Miscellaneous', 'Various', true, true, ['Other', 'State warehouse rent', 'UCL']), f('Demurrages', 'Shipping Line', true, true, ['Demurrage', 'Detention']),
];
/** Costs that have no estimate, such as duty and transport. They count once they are booked on a file. */
export const BOOKED_ONLY = 'Duty, transport and other booked costs';

export interface Client { id?: string; name: string; on: string[] }
export interface Assumptions { history: number; charges: Charge[]; standard: string[]; clients: Client[]; demurrage: Levels }
export function assumptions(settings: Record<string, unknown>): Assumptions {
  const v = (settings['forecast.assumptions'] ?? {}) as Partial<Assumptions>;
  const target = Number((settings.sla_targets as { arrival_to_clear_days?: number } | undefined)?.arrival_to_clear_days);
  return {
    demurrage: { rate1: 0, days1: 7, rate2: 0, days2: 14, rate3: 0, currency: 'USD', clear: target > 0 ? target : 7, ...v.demurrage },
    history: v.history ?? 4, clients: v.clients ?? [], standard: v.standard ?? [],
    charges: CHARGES.map((c) => ({ r20: 0, r40: 0, flat: 0, pct: 0, currency: 'GHS', name: c.name, days: c.days, payee: c.payee, imports: c.imports, exports: c.exports, ...v.charges?.find((x) => x.name === c.name) })),
  };
}
const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** The charges we pay for a customer. One that is not in the list gets the usual ones. */
export const clientOf = (a: Assumptions, id: string, name: string) => a.clients.find((c) => c.id === id) ?? a.clients.find((c) => !c.id && plain(c.name) === plain(name));

/** How many 20ft and 40ft containers a file has. Null = not known. */
export function boxesOf(spec: string | null, teu: number | null, sizes: (string | null)[] = []): { n20: number; n40: number } | null {
  const n = { n20: 0, n40: 0 };
  for (const m of (spec ?? '').matchAll(/(\d{1,3})\s*[x×*]\s*(20|40|45)/gi)) n[m[2] === '20' ? 'n20' : 'n40'] += Number(m[1]);
  const read = { n20: sizes.filter((s) => /^\s*2/.test(s ?? '')).length, n40: sizes.filter((s) => /^\s*4/.test(s ?? '')).length };
  if (read.n20 + read.n40 >= Math.max(1, n.n20 + n.n40) && read.n20 + read.n40 === sizes.length) return read;
  if (n.n20 + n.n40) return n;
  // Only a number: the TEU says which size it is.
  const c = /^\s*(\d{1,3})\s*$/.exec(spec ?? '');
  if (c && teu) { const k = Number(c[1]); if (k && teu === k) return { n20: k, n40: 0 }; if (k && teu === 2 * k) return { n20: 0, n40: k }; }
  return null;
}

export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);
export const monday = (d: string) => addDays(d, -((new Date(d).getUTCDay() + 6) % 7));

/** The day the ship is expected, or why it cannot be used. Exports without one: the day it leaves. */
export function shipDate(s: { service_type: string; eta: string | null; etd: string | null }): { on: string } | { why: string } {
  if (s.eta) return s.etd && s.eta < s.etd ? { why: 'ETA is before the ship left' } : { on: s.eta };
  return s.service_type === 'Export' && s.etd ? { on: s.etd } : { why: 'No ETA' };
}

export interface FcFile { id: string; file_ref: string; customer_id: string; customer_name: string; service_type: string; status: Stage; eta: string | null; etd: string | null; container_spec: string | null; teu: number | null;
  cleared: boolean; line_paid_on: string | null; terminal_paid_on: string | null; cif_value: number | null; sizes: (string | null)[]; costs: Booked[] }
/** A cost on a file, from costLine(): `left` = still to be paid, in GHS. `deadline` = of the payment request that waits. */
export interface Booked { category: string; text: string; left: number; deadline: string | null; state: CostState }
export interface Item { file: FcFile; charge: string; payee: string; amount: number; on: string | null; booked: boolean }
export interface Gap { file: FcFile; why: string }

const DONE: Stage[] = ['Released', 'Transport Arranged', 'In Transit', 'Delivered', 'Invoicing Pending', 'Invoiced', 'Closed'];
const round = (v: number) => Math.round(v * 100) / 100;

/** Every payment still to be made. `gaps`: files whose estimate is not complete, and why. */
export function forecast(files: FcFile[], a: Assumptions, rate: (currency: string) => number): { items: Item[]; gaps: Gap[] } {
  const items: Item[] = [], gaps: Gap[] = [];
  for (const s of files) {
    const ship = shipDate(s), at = (days: number) => ('on' in ship ? addDays(ship.on, days) : null);
    const of = (b: Booked) => CHARGES.find((c) => c.word && b.category === 'Other' && c.word.test(b.text)) ?? CHARGES.find((c) => c.costs.includes(b.category));
    let undated = false;
    const add = (charge: string, payee: string, amount: number, on: string | null, booked: boolean) => { if (amount > 0) { items.push({ file: s, charge, payee, amount: round(amount), on, booked }); undated ||= !on; } };
    for (const b of s.costs) {
      const c = of(b), as = a.charges.find((x) => x.name === c?.name);
      add(c?.name ?? BOOKED_ONLY, as?.payee ?? 'Various', b.left, b.deadline?.slice(0, 10) ?? at(as?.days ?? -7), true);
    }
    // Released or cleared: the line and the terminal have been paid, or the cargo would still be there.
    if (!s.cleared && !DONE.includes(s.status) && (s.service_type === 'Import' || s.service_type === 'Export')) {
      const on = clientOf(a, s.customer_id, s.customer_name)?.on ?? a.standard, boxes = boxesOf(s.container_spec, s.teu, s.sizes);
      let size = false, cif = false;
      for (const c of a.charges) {
        // Demurrage goes per day: see demurrage.ts.
        if (c.name === 'Demurrages' || !on.includes(c.name) || !(s.service_type === 'Export' ? c.exports : c.imports) || s.costs.some((b) => of(b)?.name === c.name)) continue;
        if ((c.name === 'Shipping Line Charges' && s.line_paid_on) || (c.name === 'Terminal Charges' && s.terminal_paid_on)) continue;
        if ((c.r20 || c.r40) && !boxes) size = true;
        if (c.pct && s.cif_value == null) cif = true;
        add(c.name, c.payee, ((boxes?.n20 ?? 0) * c.r20 + (boxes?.n40 ?? 0) * c.r40 + c.flat) * rate(c.currency) + (c.pct / 100) * (s.cif_value ?? 0), at(c.days), false);
      }
      if (size) gaps.push({ file: s, why: 'Container sizes not known' });
      if (cif) gaps.push({ file: s, why: 'CIF value missing' });
    }
    if ((undated || gaps.some((g) => g.file === s)) && 'why' in ship) gaps.push({ file: s, why: ship.why });
  }
  return { items, gaps };
}

export interface Period { key: string; from: string; to: string; past: boolean; now: boolean }
/** The columns of the forecast: some weeks (or a month) back, this one, and ahead as far as there is something to pay (at least `min`). */
export function periods(by: 'week' | 'month', today: string, items: Item[], history: number): Period[] {
  const start = (d: string) => (by === 'week' ? monday(d) : `${d.slice(0, 7)}-01`);
  const step = (d: string, n: number) => (by === 'week' ? addDays(d, n * 7) : new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10));
  const now = start(today), last = items.reduce((m, i) => (i.on && i.on > m ? i.on : m), now), out: Period[] = [];
  const back = by === 'week' ? history : Math.ceil(history / 4), min = by === 'week' ? 6 : 3, max = by === 'week' ? 13 : 12;
  for (let n = -back; n < max && (n < min || step(now, n) <= last); n++) { const from = step(now, n); out.push({ key: from, from, to: addDays(step(now, n + 1), -1), past: n < 0, now: n === 0 }); }
  return out;
}
export const total = (items: Item[]) => round(items.reduce((t, i) => t + i.amount, 0));
export const between = (items: Item[], from: string, to: string) => items.filter((i) => i.on && i.on >= from && i.on <= to);
