import { addDays, boxesOf, clientOf, shipDate, type Assumptions, type FcFile, type Gap, type Item } from './forecast';
import type { Stage } from './constants';

/**
 * The demurrage forecast for imports by sea.
 *   Free until = arrival (or ETA) + free days: the same day the rest of the app counts to.
 *   Every day after it costs, per container: level 1 for its days, then level 2 for its days, then level 3.
 *   Expected to leave = `clear` days after arrival or, when that day has passed, `clear` days from today.
 */
export interface Levels { rate1: number; days1: number; rate2: number; days2: number; rate3: number; currency: string; clear: number }
export const hasLevels = (l: Levels) => !!(l.rate1 || l.rate2 || l.rate3);
/** What one container costs after `days` days over its free time. */
export function demurrageCost(days: number, l: Levels): number {
  const d = Math.max(0, Math.floor(days)), one = Math.min(d, l.days1), two = Math.min(d - one, l.days2);
  return one * l.rate1 + two * l.rate2 + (d - one - two) * l.rate3;
}
/** The level of a day over free time: 0 = still free. */
export const levelOf = (days: number, l: Levels): 0 | 1 | 2 | 3 => (days <= 0 ? 0 : days <= l.days1 ? 1 : days <= l.days1 + l.days2 ? 2 : 3);
const rateOf = (days: number, l: Levels) => [0, l.rate1, l.rate2, l.rate3][levelOf(days, l)]!;
const between = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export interface Box { arrived: string | null; free: number | null; out: boolean }
export interface DmFile extends FcFile { mode: string | null; ata: string | null; free_days: number | null; boxes: Box[] }
export interface DmRow { file: DmFile; arrived: string; /** False: only the ETA is known. */ sure: boolean; /** The first container to run out. */ freeUntil: string; count: number; over: number; level: 0 | 1 | 2 | 3; soFar: number; nextDay: number; leaves: string; forecast: number }

const GONE: Stage[] = ['Released', 'Transport Arranged', 'In Transit', 'Delivered', 'Invoicing Pending', 'Invoiced', 'Closed'];
const round = (v: number) => Math.round(v * 100) / 100;

/** Every file with containers that cost demurrage now, or will before they are expected to leave, or run out of free time within a week. */
export function demurrage(files: DmFile[], a: Assumptions, rate: (currency: string) => number, freeDays: number, today: string): { rows: DmRow[]; items: Item[]; gaps: Gap[] } {
  const l = a.demurrage, charge = a.charges.find((c) => c.name === 'Demurrages')!, rows: DmRow[] = [], gaps: Gap[] = [];
  for (const s of hasLevels(l) && charge.imports ? files : []) {
    if (s.service_type !== 'Import' || s.mode === 'Air' || s.mode === 'Road' || s.cleared || GONE.includes(s.status)) continue;
    // A booked demurrage cost replaces the estimate, as for every other charge.
    if (!(clientOf(a, s.customer_id, s.customer_name)?.on ?? a.standard).includes(charge.name) || s.costs.some((c) => c.category === 'Demurrage')) continue;
    const ship = shipDate(s), known = s.ata ?? s.boxes.map((b) => b.arrived).filter(Boolean).sort()[0] ?? null, arrived = known ?? ('on' in ship ? ship.on : null);
    if (!arrived) { gaps.push({ file: s, why: 'why' in ship ? ship.why : 'No ETA' }); continue; }
    const n = boxesOf(s.container_spec, s.teu, s.sizes), stated = n ? n.n20 + n.n40 : 0;
    // Containers that are only a number on the file follow the dates of the file.
    const all: Box[] = [...s.boxes, ...Array.from({ length: Math.max(0, stated - s.boxes.length) }, () => ({ arrived: null, free: null, out: false }))];
    if (!all.length) { gaps.push({ file: s, why: 'Number of containers not known' }); continue; }
    const ends = all.filter((b) => !b.out).map((b) => addDays(b.arrived ?? arrived, b.free ?? s.free_days ?? freeDays)).sort();
    if (!ends.length) continue;
    const planned = addDays(arrived, l.clear), leaves = planned >= today ? planned : addDays(today, l.clear), fx = rate(l.currency);
    const at = (day: string) => round(ends.reduce((t, e) => t + demurrageCost(between(e, day), l), 0) * fx);
    const over = Math.max(0, between(ends[0]!, today)), tomorrow = addDays(today, 1);
    const row: DmRow = { file: s, arrived, sure: !!known, freeUntil: ends[0]!, count: ends.length, over, level: levelOf(over, l), soFar: at(today), nextDay: round(ends.reduce((t, e) => t + rateOf(between(e, tomorrow), l), 0) * fx), leaves, forecast: at(leaves) };
    if (row.forecast || row.soFar || (row.freeUntil >= today && row.freeUntil <= addDays(today, 7))) rows.push(row);
  }
  rows.sort((p, q) => q.forecast - p.forecast || p.freeUntil.localeCompare(q.freeUntil));
  return { rows, gaps, items: rows.filter((r) => r.forecast > 0).map((r) => ({ file: r.file, charge: charge.name, payee: charge.payee, amount: r.forecast, on: r.leaves, booked: false })) };
}
