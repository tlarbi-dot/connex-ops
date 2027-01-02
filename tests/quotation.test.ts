import { test } from 'node:test';
import assert from 'node:assert/strict';
import { due, expired, lineSum, nextStep, priceFor, rateOld, totals, winRate, type Line } from '../src/lib/quotation/parts';

const line = (x: Partial<Line> = {}): Line => ({ d: 'Agency fee', qty: 1, price: 100, cost: 60, cc: 'USD', cr: 10, tx: true, ...x });
const q = (x = {}) => ({ status: 'Sent', requested_on: '2027-01-01', sent_on: '2027-01-02', valid_until: '2027-01-20', follow_up_on: '2027-01-05', decided_on: null, ...x }) as Parameters<typeof due>[0];

test('a cost in another currency is converted at its own rate', () => {
  assert.deepEqual(lineSum(line({ qty: 2, cost: 300, cc: 'GHS', cr: 1 }), 'USD', 12), { price: 200, cost: 50, profit: 150 });
  assert.deepEqual(lineSum(line({ price: 1500, cost: 100 }), 'GHS', 1), { price: 1500, cost: 1000, profit: 500 });
});
test('profit is before tax, and only on taxed lines tax is added', () => {
  const t = totals([line(), line({ price: 50, cost: null, tx: false })], 'USD', 10, 20);
  assert.deepEqual([t.price, t.cost, t.tax, t.total, t.profit, t.unknown], [150, 60, 20, 170, 90, 1]);
  assert.equal(t.margin, 60);
  assert.equal(totals([], 'GHS', 1, 0).margin, null);
});
test('half a cent goes up, as in the database; a loss is below zero', () => {
  assert.equal(lineSum(line({ price: 1.005 }), 'USD', 10).price, 1.01);
  assert.equal(totals([line({ price: 40 })], 'USD', 10, 0).profit, -20);
});
test('what to do next', () => {
  assert.equal(nextStep(q(), '2027-01-05').text, 'Follow up today'); assert.equal(nextStep(q(), '2027-01-07').cls, 'bad'); assert.equal(nextStep(q(), '2027-01-04').text, 'Follow up in 1 day');
  assert.equal(nextStep(q({ status: 'Draft' }), '2027-01-04').text, 'Send it: asked 3 days ago'); assert.equal(nextStep(q({ follow_up_on: null }), '2027-01-04').text, 'Plan a follow-up');
  assert.deepEqual([due(q(), '2027-01-04'), due(q(), '2027-01-05'), due(q({ status: 'Accepted' }), '2027-01-09')], [false, true, false]);
  assert.deepEqual([expired(q(), '2027-01-20'), expired(q(), '2027-01-21')], [false, true]);
});
test('win rate counts answers only', () => {
  assert.deepEqual(winRate([{ status: 'Accepted' }, { status: 'Declined' }, { status: 'Sent' }, { status: 'Accepted' }, { status: 'Draft' }]), { won: 2, all: 3, pct: (2 / 3) * 100 });
});
test('markup is on top of our cost, margin is a part of the price', () => {
  assert.deepEqual([priceFor(100, 20, 'markup'), priceFor(100, 20, 'margin'), priceFor(0, 20, 'margin'), priceFor(1.1, 10, 'markup')], [120, 125, 0, 1.21]);
  assert.equal(priceFor(100, 33, 'margin'), 149.26);   // never below the margin that was asked
  assert.deepEqual([priceFor(100, 100, 'margin'), priceFor(100, -1, 'markup'), priceFor(100, 150, 'markup')], [null, null, 250]);
});
test('a rate is out of date after its last day', () => {
  const r = { status: 'Received', valid_until: '2027-01-10' };
  assert.deepEqual([rateOld(r, '2027-01-10'), rateOld(r, '2027-01-11'), rateOld({ ...r, status: 'Waiting' }, '2027-02-01'), rateOld({ ...r, valid_until: null }, '2027-02-01')], [false, true, false, false]);
});
