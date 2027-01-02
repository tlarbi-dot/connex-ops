import type { Tables } from '../database.types';
import { addDays } from '../forecast';

export type Quotation = Tables<'quotations'>;
/** One line: what the client pays (price) and what it costs us (cost, in its own currency cc at cr GHS). An empty cost is not known yet. */
export interface Line { d: string; unit?: string | null; qty: number; price: number; cost: number | null; cc: string; cr: number; tx: boolean; /** Who gave us the rate. Never on the paper of the client. */ s?: string | null; /** The supplier rate it was taken from. */ r?: string | null }

export type Supplier = Tables<'rate_suppliers'>;
export type SupplierRate = Tables<'supplier_rates'>;
/** One line of what a supplier charges, in the currency of their rate. */
export interface RateLine { d: string; unit?: string | null; qty: number; cost: number }
export const rateLines = (r: Pick<SupplierRate, 'lines'>) => (Array.isArray(r.lines) ? r.lines : []) as unknown as RateLine[];
export const KINDS = ['Company', 'Individual'] as const;
export const RATE_STATUS = ['Waiting', 'Received', 'No rate'] as const;
export const INCOTERMS = [['EXW', 'Ex Works'], ['FCA', 'Free Carrier'], ['FAS', 'Free Alongside Ship'], ['FOB', 'Free On Board'], ['CFR', 'Cost and Freight'], ['CIF', 'Cost, Insurance and Freight'], ['CPT', 'Carriage Paid To'], ['CIP', 'Carriage and Insurance Paid To'], ['DAP', 'Delivered At Place'], ['DPU', 'Delivered at Place Unloaded'], ['DDP', 'Delivered Duty Paid']].map(([value, t]) => ({ value: value!, label: `${value} · ${t}` }));
export const incotermName = (v: string | null) => INCOTERMS.find((i) => i.value === v)?.label.replace(' · ', ' - ') ?? null;
/** Names offered while typing what a supplier charges. Anything else can be typed. */
export const RATE_ITEMS = ['Pick-up at the factory', 'Export clearance', 'Origin terminal charges', 'Origin documentation', 'Ocean freight', 'Air freight', 'Insurance', 'Destination charges', 'Haulage', 'Agency fee'];

/** The database refuses more. */
export const MAX_LINES = 40;
export const HOW = ['Phone call', 'Email', 'WhatsApp', 'Meeting', 'Other'] as const;
export const SERVICES = ['Import clearance', 'Export clearance', 'Transit', 'Freight forwarding', 'Haulage / transport', 'Warehousing', 'Door to door', 'Other'];
/** Names offered while typing a line. Anything else can be typed. */
export const ITEMS = ['Agency fee', 'Documentation fee', 'Customs duty and taxes', 'Shipping line charges', 'Terminal charges', 'Ocean freight', 'Air freight', 'Haulage', 'Warehousing', 'EPA fee', 'GSA fee', 'FDA fee', 'Phyto fee', 'Customs examination', 'Insurance'];
export const UNITS = ['Shipment', '20 ft', '40 ft', 'Container', 'Truck', 'BL', 'Day', 'Ton', 'CBM', 'kg'];

/** To the cent, as the database does it: 1.005 is 1.01, although a computer keeps it as 1.00499… */
const r2 = (v: number) => Math.round(Number((v * 100).toPrecision(13))) / 100;
export const linesOf = (q: Pick<Quotation, 'lines'>) => (Array.isArray(q.lines) ? q.lines : []) as unknown as Line[];

/** One line in the currency of the quotation. */
export function lineSum(l: Line, currency: string, fx: number) {
  const price = r2(l.qty * l.price), cost = l.cost == null ? null : r2(l.qty * l.cost * (l.cc === currency ? 1 : l.cr / fx));
  return { price, cost, profit: cost == null ? null : r2(price - cost) };
}
/** The same sums as private.quotation_rules() in the database. Profit is before tax, as tax is not ours. */
export function totals(lines: Line[], currency: string, fx: number, taxPct: number) {
  const s = lines.map((l) => lineSum(l, currency, fx));
  const price = r2(s.reduce((a, l) => a + l.price, 0)), cost = r2(s.reduce((a, l) => a + (l.cost ?? 0), 0)), taxed = s.reduce((a, l, i) => a + (lines[i]!.tx ? l.price : 0), 0);
  const tax = r2((taxed * taxPct) / 100), profit = r2(price - cost);
  return { price, cost, tax, total: r2(price + tax), profit, margin: marginOf(price, cost), unknown: s.filter((l) => l.cost == null).length };
}
/** markup = a part on top of our cost (100 + 20% = 120). margin = a part of the price (20% of 125). */
export type How = 'markup' | 'margin';
/** The price for the client of something that costs us this much, never rounded down. Nothing when the percent makes no sense. */
export function priceFor(cost: number, percent: number, how: How) {
  if (!(percent >= 0) || (how === 'margin' && percent >= 100) || percent > 1000) return null;
  return Math.ceil(Number(((how === 'markup' ? cost * (1 + percent / 100) : cost / (1 - percent / 100)) * 100).toPrecision(13)) - 1e-6) / 100 + 0;   // + 0: never -0
}
/** A received rate past its last day. */
export const rateOld = (r: Pick<SupplierRate, 'status' | 'valid_until'>, today: string) => r.status === 'Received' && !!r.valid_until && r.valid_until < today;
/** Profit as a part of the price, in percent. */
export const marginOf = (price: number, cost: number) => (price > 0 ? ((price - cost) / price) * 100 : null);
export const pct = (v: number | null) => (v == null ? '—' : `${v.toFixed(1)}%`);

type Track = Pick<Quotation, 'status' | 'valid_until' | 'follow_up_on' | 'sent_on' | 'requested_on' | 'decided_on'>;
/** Sent, without an answer, and past its last day. */
export const expired = (q: Track, today: string) => q.status === 'Sent' && !!q.valid_until && q.valid_until < today;
/** The client must be contacted today or should have been. */
export const due = (q: Track, today: string) => q.status === 'Sent' && !!q.follow_up_on && q.follow_up_on <= today;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
/** What has to happen next, in words. */
export function nextStep(q: Track, today: string): { text: string; cls: '' | 'warn' | 'bad' } {
  if (q.status === 'Draft') { const d = daysBetween(q.requested_on, today); return { text: d > 0 ? `Send it: asked ${d} ${d === 1 ? 'day' : 'days'} ago` : 'Send it', cls: d > 2 ? 'bad' : 'warn' }; }
  if (q.status !== 'Sent') return { text: q.status === 'Accepted' ? 'Won' : 'Lost', cls: '' };
  if (!q.follow_up_on) return { text: 'Plan a follow-up', cls: 'warn' };
  const late = daysBetween(q.follow_up_on, today);
  return late > 0 ? { text: `Follow up: ${late} ${late === 1 ? 'day' : 'days'} late`, cls: 'bad' } : late === 0 ? { text: 'Follow up today', cls: 'warn' } : { text: `Follow up in ${-late} ${late === -1 ? 'day' : 'days'}`, cls: '' };
}
/** Of the quotations with an answer, how many were accepted. */
export function winRate(qs: Pick<Quotation, 'status'>[]) {
  const won = qs.filter((q) => q.status === 'Accepted').length, all = won + qs.filter((q) => q.status === 'Declined').length;
  return { won, all, pct: all ? (won / all) * 100 : null };
}
export const inDays = (n: number, from = new Date().toISOString().slice(0, 10)) => addDays(from, n);
export const quotePath = (id: string, how: 'print' | 'download') => `/quotation-pdf?id=${id}&${how}=1`;
