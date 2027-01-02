import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ledger as books } from '../src/lib/ledger';
import { feeOn, invoiceParts } from '../src/lib/billing';
import type { Tables } from '../src/lib/database.types';
import { exact } from '../src/lib/format';

const usd = { currency: 'USD', fx_rate: 10 }, ghs = { currency: 'GHS', fx_rate: 1 };
const none = { vat: 20, pct: null }, ledger = (s: Parameters<typeof books>[0], c: Tables<'cost_lines'>[], p: never[], i: Parameters<typeof books>[3], t: Parameters<typeof books>[4] = none) => books(s, c, p, i, t);
const file = (x = {}) => ({ ...usd, quoted_amount: 800, estimated_cost: 90, actual_cost: null, invoiced_amount: null, disbursement_fee: null, fee_lines: null, status: 'Released' as const, ...x });
const cost = (id: string, category: string, x = {}) => ({ id, category, ...ghs, estimated_amount: null, actual_amount: null, variance: null, billable_to_customer: true, paid_on: null, ...x }) as unknown as Tables<'cost_lines'>;
const pay = (cost_line_id: string, amount: number, status: string, x = {}) => ({ id: cost_line_id + status, cost_line_id, amount, status, ...ghs, ...x }) as never;
const inv = (amount: number, refund_amount: number, x = {}) => ({ ...usd, amount, refund_amount, disbursement_fee: 0, vat_amount: 0, amount_paid: 0, status: 'Issued', ...x });

test('nothing booked: the plan counts', () => {
  const b = ledger(file(), [], [], []);
  assert.equal(b.profit, 710); assert.equal(b.planned, 90); assert.equal(b.accrued, 90); assert.equal(b.fee.accrued, 800); assert.equal(b.toPay, 0);
});
test('accrued, to pay, part-paid and paid', () => {
  const b = ledger(file({ actual_cost: 50 }), [
    cost('a', 'Duty', { estimated_amount: 5000 }), cost('b', 'Terminal', { actual_amount: 1000 }), cost('c', 'Shipping line', { ...usd, actual_amount: 300 }),
    cost('d', 'EPA fee', { actual_amount: 500, billable_to_customer: false, paid_on: '2026-12-01' })],
  [pay('b', 1000, 'Rejected'), pay('c', 1000, 'Paid'), pay('a', 5000, 'Submitted')], []);
  assert.deepEqual(b.lines.map((l) => [l.state, l.paid, l.left]), [['Accrued', 0, 5000], ['To pay', 0, 1000], ['Part-paid', 100, 200], ['Paid', 500, 0]]);
  assert.equal(b.lines[0]!.waiting.length, 1); assert.equal(b.lines[1]!.requested, false);
  assert.equal(b.accrued, 500); assert.equal(b.toPay, 300); assert.equal(b.own.total, 50); assert.equal(b.profit, 750);
  assert.equal(b.refunded.total, 900); assert.equal(b.refunded.toBill, 900); assert.deepEqual(b.refunded.rows.map((r) => r.category), ['Shipping line', 'Terminal', 'Duty']);
});
test('invoices: the fee is revenue, the refunds are not', () => {
  const costs = [cost('b', 'Terminal', { actual_amount: 1000 })];
  let b = ledger(file({ invoiced_amount: 500 }), costs, [], [inv(600, 100, { amount_paid: 250, status: 'Part-paid' })]);
  assert.equal(b.revenue, 500); assert.equal(b.fee.billed, 500); assert.equal(b.fee.accrued, 0); assert.equal(b.fee.notInvoiced, 300); assert.equal(b.refunded.toBill, 0); assert.equal(b.owed, 350);
  b = ledger(file({ invoiced_amount: 800 }), costs, [], [inv(900, 100, { status: 'Draft' })]);
  assert.equal(b.fee.billed, 0); assert.equal(b.fee.accrued, 800); assert.equal(b.refunded.toBill, 100); assert.equal(b.owed, 0);
});
test('a file from the register that is already invoiced', () => {
  const b = ledger(file({ status: 'Closed' }), [], [], []);
  assert.equal(b.fee.billed, 800); assert.equal(b.fee.accrued, 0); assert.equal(b.margin, 88.75);
});
test('amounts in accounts', () => { assert.equal(exact(-1234.5), '(GH₵1,234.50)'); assert.equal(exact(-0.001, 'USD'), '$0.00'); assert.equal(exact(null), '—'); });
test('an invoice: outlay at cost, VAT on our fees and the disbursement fee', () => {
  const p = invoiceParts(1000, 5000, { vat: 20, pct: 6 });
  assert.deepEqual(p, { fee: 1000, outlay: 5000, disbursement: 300, vat: 260, amount: 6560 });
  assert.equal(feeOn({ amount: 6560, refund_amount: 5000, disbursement_fee: 300, vat_amount: 260 }), 1000);
  assert.equal(invoiceParts(1000, 5000, none).amount, 6200); assert.equal(invoiceParts(0, 5000, none).vat, 0);
  assert.equal(invoiceParts(33.33, 100.1, { vat: 20, pct: 5 }).disbursement, 5.01);
});
test('inlay, outlay and what the customer pays', () => {
  const t = { vat: 20, pct: 5 }, costs = [cost('a', 'Duty', { actual_amount: 10000 })], fees = [{ n: 'Agency fee', a: 300 }, { n: 'Customs clearance fee', a: 500 }];
  let b = ledger(file({ disbursement_fee: 50, fee_lines: fees }), costs, [], [], t);
  assert.equal(b.revenue, 850); assert.equal(b.profit, 760); assert.equal(b.fee.accrued, 850); assert.equal(b.split.length, 2);
  assert.deepEqual(b.bill!.all, { done: 0, left: 2020, total: 2020 }); assert.equal(b.bill!.vat.total, 170);
  // Half of the outlay is invoiced with its disbursement fee; our fee comes later.
  b = ledger(file({ disbursement_fee: 50, fee_lines: fees }), costs, [], [inv(530, 500, { disbursement_fee: 25, vat_amount: 5 })], t);
  assert.equal(b.revenue, 850); assert.equal(b.fees.billed, 0); assert.equal(b.disbursement.billed, 25); assert.equal(b.disbursement.accrued, 25);
  assert.deepEqual(b.bill!.all, { done: 530, left: 1490, total: 2020 });
  // All of it.
  b = ledger(file({ disbursement_fee: 50, fee_lines: fees, invoiced_amount: 850 }), costs, [], [inv(2020, 1000, { disbursement_fee: 50, vat_amount: 170 })], t);
  assert.equal(b.revenue, 850); assert.equal(b.fee.accrued, 0); assert.equal(b.fees.total, 800); assert.deepEqual(b.bill!.all, { done: 2020, left: 0, total: 2020 }); assert.equal(b.owed, 2020);
  // A lower total that waits for approval shows no split; a register file has no bill here.
  assert.equal(ledger(file({ quoted_amount: 900, fee_lines: fees }), [], [], [], t).split.length, 0); assert.equal(ledger(file({ status: 'Closed' }), [], [], [], t).bill, null);
});
