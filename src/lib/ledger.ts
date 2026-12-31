import type { Tables } from './database.types';
import { costOrder } from './constants';
import { sum } from './metrics';

/**
 * The accounts of one file, in the currency of the file; every record counts at its own exchange rate.
 *   Accrued: a cost that is expected but has no bill yet, or a fee that is agreed but not invoiced yet.
 *   Refunded costs (duty, shipping line…) are paid for the customer: they are shown, but are no part of the profit.
 */
type Cur = { currency: string; fx_rate: number };
type File = Cur & Pick<Tables<'shipments'>, 'quoted_amount' | 'estimated_cost' | 'actual_cost' | 'invoiced_amount' | 'status'>;
type Pay = Cur & Pick<Tables<'payment_requests'>, 'id' | 'cost_line_id' | 'amount' | 'status'>;
type Inv = Cur & Pick<Tables<'invoices'>, 'amount' | 'refund_amount' | 'amount_paid'> & { status: string };
export type CostState = 'Accrued' | 'To pay' | 'Part-paid' | 'Paid';

const round = (v: number) => Math.round(v * 100) / 100;
const into = (v: number, from: Cur, to: Cur) => (from.currency === to.currency ? v : (v * from.fx_rate) / to.fx_rate);
const PAID = ['Paid', 'Receipted'];

/** One cost, in its own currency. */
export function costLine<L extends Tables<'cost_lines'>>(l: L, pays: Pay[]) {
  const mine = pays.filter((p) => p.cost_line_id === l.id && p.status !== 'Rejected');
  const due = l.actual_amount ?? l.estimated_amount ?? 0;
  const paid = l.paid_on ? due : round(sum(mine.filter((p) => PAID.includes(p.status)), (p) => into(p.amount, p, l)));
  const left = round(due - paid), known = l.actual_amount != null;
  const state: CostState = !known ? 'Accrued' : left <= 0 && (paid > 0 || !!l.paid_on || due <= 0) ? 'Paid' : paid > 0 ? 'Part-paid' : 'To pay';
  return { ...l, due, paid, left: Math.max(0, left), state, waiting: mine.filter((p) => !PAID.includes(p.status)), requested: mine.length > 0 };
}

export function ledger<L extends Tables<'cost_lines'>>(s: File, costs: L[], pays: Pay[], invoices: Inv[]) {
  const lines = costs.map((l) => costLine(l, pays));
  type Row = (typeof lines)[number];
  const add = (xs: Row[]) => ({
    expected: round(sum(xs, (l) => into(l.estimated_amount ?? 0, l, s))), actual: round(sum(xs, (l) => into(l.actual_amount ?? 0, l, s))),
    accrued: round(sum(xs, (l) => (l.actual_amount == null ? into(l.due, l, s) : 0))), total: round(sum(xs, (l) => into(l.due, l, s))),
    paid: round(sum(xs, (l) => into(l.paid, l, s))), toPay: round(sum(xs, (l) => (l.actual_amount == null ? 0 : into(l.left, l, s)))),
  });
  const group = (xs: Row[]) => [...new Set(xs.map((l) => l.category))].sort((a, b) => costOrder(a) - costOrder(b)).map((category) => ({ category, ...add(xs.filter((l) => l.category === category)) }));
  const own = lines.filter((l) => !l.billable_to_customer), refunded = lines.filter((l) => l.billable_to_customer);

  // The same revenue and cost as in Finance, the Monthly dashboard and the margin of the file.
  const revenue = s.invoiced_amount ?? s.quoted_amount ?? 0, cost = s.actual_cost ?? s.estimated_cost ?? 0;
  const issued = invoices.filter((i) => i.status !== 'Draft');
  // Files from the register can be invoiced without an invoice here.
  const billed = invoices.length ? round(sum(issued, (i) => into(i.amount - i.refund_amount, i, s))) : s.invoiced_amount ?? (['Invoiced', 'Closed'].includes(s.status) ? revenue : 0);
  const refundsBilled = round(sum(issued, (i) => into(i.refund_amount, i, s))), charges = add(refunded);
  return {
    lines, own: { rows: group(own), ...add(own) }, refunded: { rows: group(refunded), ...charges, billed: refundsBilled, toBill: round(charges.total - refundsBilled) },
    // Nothing booked yet: the planned cost of the price list, the register or File details stands in.
    planned: own.length ? null : s.estimated_cost,
    fee: { expected: s.quoted_amount, billed, accrued: round(Math.max(0, revenue - billed)), notInvoiced: round(Math.max(0, (s.quoted_amount ?? 0) - billed)) },
    revenue, cost, profit: round(revenue - cost), margin: revenue ? ((revenue - cost) / revenue) * 100 : null,
    accrued: round(add(lines).accrued + (own.length ? 0 : s.estimated_cost ?? 0)), toPay: add(lines).toPay,
    owed: round(sum(issued, (i) => into(Math.max(0, i.amount - i.amount_paid), i, s))),
  };
}
