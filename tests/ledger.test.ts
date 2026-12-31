import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ledger } from '../src/lib/ledger';
import type { Tables } from '../src/lib/database.types';
import { exact } from '../src/lib/format';

const usd = { currency: 'USD', fx_rate: 10 }, ghs = { currency: 'GHS', fx_rate: 1 };
const file = (x = {}) => ({ ...usd, quoted_amount: 800, estimated_cost: 90, actual_cost: null, invoiced_amount: null, status: 'Released' as const, ...x });
const cost = (id: string, category: string, x = {}) => ({ id, category, ...ghs, estimated_amount: null, actual_amount: null, variance: null, billable_to_customer: true, paid_on: null, ...x }) as unknown as Tables<'cost_lines'>;
const pay = (cost_line_id: string, amount: number, status: string, x = {}) => ({ id: cost_line_id + status, cost_line_id, amount, status, ...ghs, ...x }) as never;
const inv = (amount: number, refund_amount: number, x = {}) => ({ ...usd, amount, refund_amount, amount_paid: 0, status: 'Issued', ...x });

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
