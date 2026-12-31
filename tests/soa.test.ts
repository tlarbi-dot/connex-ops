import { test } from 'node:test';
import assert from 'node:assert/strict';
import { owedBy, soa, type Receipt, type SoaInvoice } from '../src/lib/soa';
import type { Facts } from '../src/lib/facts';

const file = (id: string, x = {}) => ({ id, file_ref: id, customer_id: 'c', status: 'Invoiced', revenue: 1000, currency: 'USD', fx_rate: 10, invoiced_at: '2026-12-01T00:00:00Z', invoice_sent_on: null, operation_date: null, cleared_on: null, delivered_at: null, closed_at: null, pre_alert_on: '2026-10-01', opened_on: null, created_at: '2026-10-01T00:00:00Z', ...x }) as unknown as Facts;
const inv = (id: string, shipment_id: string, x = {}) => ({ id, shipment_id, invoice_no: id, invoice_date: '2026-12-10', due_date: null, amount: 600, refund_amount: 0, amount_paid: 0, paid_at: null, currency: 'USD', fx_rate: 10, status: 'Issued', ...x }) as SoaInvoice;
const rec = (shipment_id: string, amount: number) => ({ id: shipment_id + amount, shipment_id, received_on: '2026-12-20', amount, currency: 'USD', fx_rate: 10, reference: null }) as Receipt;
const T = '2026-12-31';

test('invoiced and closed files both count as owed, open files do not', () => {
  const r = soa([file('A'), file('B', { status: 'Closed' }), file('C', { status: 'Released' })], [], [], T);
  assert.deepEqual(r.lines.map((l) => [l.key, l.left, l.days, l.band]), [['A', 1000, 30, '0'], ['B', 1000, 30, '0']]);
});
test('payments come off, in part or in full', () => {
  const r = soa([file('A'), file('B')], [], [rec('A', 400), rec('B', 250.5), rec('B', 749.5)], T);
  assert.deepEqual(r.lines.map((l) => [l.paid, l.left]), [[400, 600], [1000, 0]]);
  assert.deepEqual(owedBy(r.lines), [{ currency: 'USD', total: 600, bands: { '0': 600 } }]);
});
test('issued invoices replace the price of the file; a draft does not', () => {
  const r = soa([file('A'), file('B', { status: 'Delivered' }), file('C')], [inv('1', 'A', { amount_paid: 100 }), inv('2', 'A'), inv('3', 'B'), inv('4', 'C', { status: 'Draft' })], [], T);
  assert.deepEqual(r.lines.map((l) => [l.key, l.amount, l.left]).sort(), [['1', 600, 500], ['2', 600, 600], ['3', 600, 600], ['C', 1000, 1000]]);
});
test('money received before the invoice was made counts once, on the oldest first', () => {
  const r = soa([file('A')], [inv('2', 'A', { invoice_date: '2026-12-12', currency: 'GHS', fx_rate: 1, amount: 3000 }), inv('1', 'A')], [rec('A', 700)], T);
  assert.deepEqual(r.lines.map((l) => [l.key, l.paid, l.left]), [['1', 600, 0], ['2', 1000, 2000]]);
});
test('no price is named, no date falls back, currencies stay apart', () => {
  const r = soa([file('A', { revenue: null }), file('B', { invoiced_at: null, cleared_on: '2026-09-20' }), file('C', { currency: 'GHS', fx_rate: 1, invoiced_at: '2027-01-05' })], [], [], T);
  assert.deepEqual(r.noPrice.map((f) => f.id), ['A']);
  assert.deepEqual(r.lines.map((l) => [l.key, l.dateIs, l.days]), [['B', 'Finished', 91], ['C', 'Invoiced', 0]]);
  assert.deepEqual(owedBy(r.lines).map((o) => [o.currency, o.bands]), [['USD', { '91': 1000 }], ['GHS', { '0': 1000 }]]);
});
