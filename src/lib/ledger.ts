import type { Tables } from './database.types';
import { costOrder } from './constants';
import { sum } from './metrics';
import { feeOn, feesOf, type Terms } from './billing';

/**
 * The accounts of one file, in the currency of the file; every record counts at its own exchange rate.
 *   Accrued: a cost that is expected but has no bill yet, or a fee that is agreed but not invoiced yet.
 *   Outlay (duty, shipping line…) is paid for the customer and billed back at cost: it is shown, but is no part of the profit.
 *   Inlay is our income: our fees and the disbursement fee on the outlay. VAT on it is not ours, so it is only on the bill.
 */
type Cur = { currency: string; fx_rate: number };
type File = Cur & Pick<Tables<'shipments'>, 'quoted_amount' | 'estimated_cost' | 'actual_cost' | 'invoiced_amount' | 'disbursement_fee' | 'fee_lines' | 'status'>;
type Pay = Cur & Pick<Tables<'payment_requests'>, 'id' | 'cost_line_id' | 'amount' | 'status'>;
type Inv = Cur & Pick<Tables<'invoices'>, 'amount' | 'refund_amount' | 'disbursement_fee' | 'vat_amount' | 'amount_paid'> & { status: string };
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

export function ledger<L extends Tables<'cost_lines'>>(s: File, costs: L[], pays: Pay[], invoices: Inv[], terms: Terms) {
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
  const disb = s.disbursement_fee ?? 0, revenue = s.invoiced_amount ?? (s.quoted_amount ?? 0) + disb, cost = s.actual_cost ?? s.estimated_cost ?? 0;
  const issued = invoices.filter((i) => i.status !== 'Draft'), total = (xs: Inv[], f: (i: Inv) => number) => round(sum(xs, (i) => into(f(i), i, s)));
  const disbOn = (i: Inv) => i.disbursement_fee, counted = invoices.length > 0 && s.invoiced_amount != null;
  const fees = counted ? total(invoices, feeOn) : s.invoiced_amount ?? s.quoted_amount ?? 0, disbursed = counted ? total(invoices, disbOn) : s.invoiced_amount != null ? 0 : disb;
  // Files from the register can be invoiced without an invoice here.
  const register = !invoices.length && (s.invoiced_amount != null || ['Invoiced', 'Closed'].includes(s.status));
  const billedFee = register ? fees : total(issued, feeOn), billedDisb = register ? disbursed : total(issued, disbOn), billed = round(billedFee + billedDisb);
  const refundsBilled = total(issued, (i) => i.refund_amount), charges = add(refunded), toBill = round(charges.total - refundsBilled);
  const entry = (expected: number | null, done: number, all: number) => ({ expected, billed: done, accrued: round(Math.max(0, all - done)), total: all });
  const split = feesOf(s.fee_lines), notInvoiced = round(Math.max(0, (s.quoted_amount ?? 0) - billedFee));

  // What the customer pays in the end: on invoices already, and still to come.
  const more = { outlay: Math.max(0, toBill), fee: notInvoiced, disbursement: round((Math.max(0, toBill) * (terms.pct ?? 0)) / 100) };
  const row = (done: number, left: number) => ({ done, left, total: round(done + left) });
  const parts = { outlay: row(refundsBilled, more.outlay), fee: row(billedFee, more.fee), disbursement: row(billedDisb, more.disbursement), vat: row(total(issued, (i) => i.vat_amount), round(((more.fee + more.disbursement) * terms.vat) / 100)) };
  const all = Object.values(parts), bill = register ? null : { ...parts, all: row(round(sum(all, (r) => r.done)), round(sum(all, (r) => r.left))) };
  return {
    lines, own: { rows: group(own), ...add(own) }, refunded: { rows: group(refunded), ...charges, billed: refundsBilled, toBill },
    // Nothing booked yet: the planned cost of the price list, the register or File details stands in.
    planned: own.length ? null : s.estimated_cost,
    /** Our income without VAT: everything together, our fees, and the disbursement fee. */
    fee: { ...entry(s.quoted_amount == null && !disb ? null : round((s.quoted_amount ?? 0) + disb), billed, revenue), notInvoiced },
    fees: entry(s.quoted_amount, billedFee, fees), disbursement: entry(disb || null, billedDisb, disbursed),
    // The fees one by one, as long as they add up: a lower total can still wait for approval.
    split: round(sum(split, (f) => f.a)) === s.quoted_amount ? split : [], bill,
    revenue, cost, profit: round(revenue - cost), margin: revenue ? ((revenue - cost) / revenue) * 100 : null,
    accrued: round(add(lines).accrued + (own.length ? 0 : s.estimated_cost ?? 0)), toPay: add(lines).toPay,
    owed: round(sum(issued, (i) => into(Math.max(0, i.amount - i.amount_paid), i, s))),
  };
}
