import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assumptions, BOOKED_ONLY, boxesOf, forecast, monday, periods, shipDate, total, type FcFile } from '../src/lib/forecast';
import { aged, bandOf } from '../src/lib/aging';
import type { Facts } from '../src/lib/facts';

// Made-up customers and rates, in the shape of the assumptions sheet.
const a = assumptions({ 'forecast.assumptions': { standard: ['Shipping Line Charges', 'Terminal Charges', 'Phyto'], charges: [
  { name: 'Shipping Line Charges', r20: 100, r40: 200 }, { name: 'Terminal Charges', r20: 10, r40: 20, currency: 'USD' }, { name: 'EPA', r20: 1, r40: 2, days: -3 }, { name: 'FDA', pct: 0.5 }, { name: 'Phyto', flat: 7 }],
  clients: [{ id: 'c1', name: 'One', on: ['Shipping Line Charges', 'Terminal Charges', 'EPA', 'FDA', 'Phyto'] }, { name: 'Two & Co.', on: ['Shipping Line Charges'] }] } });
const rate = (c: string) => (c === 'USD' ? 10 : 1);
const file = (x: Partial<FcFile> = {}): FcFile => ({ id: 'f', file_ref: 'F1', customer_id: 'c1', customer_name: 'One', service_type: 'Import', status: 'New', eta: '2026-12-20', etd: null, container_spec: '2 x 20, 1 X40FT', teu: 4, cleared: false, line_paid_on: null, terminal_paid_on: null, cif_value: 1000, sizes: [], costs: [], ...x });
const run = (x: Partial<FcFile> = {}) => { const r = forecast([file(x)], a, rate); return { by: Object.fromEntries(r.items.map((i) => [i.charge, i.amount])), on: Object.fromEntries(r.items.map((i) => [i.charge, i.on])), gaps: r.gaps.map((g) => g.why) }; };

test('the formula of the sheet', () => {
  const r = run();
  assert.deepEqual(r.by, { 'Shipping Line Charges': 400, 'Terminal Charges': 400, EPA: 4, FDA: 5 });          // Phyto is for exports only
  assert.equal(r.on['Shipping Line Charges'], '2026-12-13'); assert.equal(r.on.EPA, '2026-12-17'); assert.deepEqual(r.gaps, []);
  assert.deepEqual(run({ service_type: 'Export' }).by, { 'Shipping Line Charges': 400, 'Terminal Charges': 400, Phyto: 7 });
});
test('customers: by id, by name, and the usual charges for the rest', () => {
  assert.deepEqual(Object.keys(run({ customer_id: 'x', customer_name: 'TWO & CO' }).by), ['Shipping Line Charges']);
  assert.deepEqual(Object.keys(run({ customer_id: 'y', customer_name: 'Three' }).by), ['Shipping Line Charges', 'Terminal Charges']);
});
test('what is booked or paid replaces the estimate', () => {
  const cost = (category: string, left: number, more = {}) => ({ category, text: '', left, deadline: null, state: 'To pay' as const, ...more });
  assert.equal(run({ costs: [cost('Shipping line', 250)] }).by['Shipping Line Charges'], 250);
  assert.equal(run({ costs: [cost('Shipping line', 0)] }).by['Shipping Line Charges'], undefined);
  assert.equal(run({ costs: [cost('Shipping line', 9, { deadline: '2026-12-30T10:00:00Z' })] }).on['Shipping Line Charges'], '2026-12-30');
  assert.equal(run({ costs: [cost('Other', 3, { text: 'FDA permit' })] }).by.FDA, 3);
  assert.equal(run({ costs: [cost('Duty', 90)] }).by[BOOKED_ONLY], 90);
  assert.equal(run({ line_paid_on: '2026-12-01' }).by['Shipping Line Charges'], undefined); assert.equal(run({ terminal_paid_on: '2026-12-01' }).by['Terminal Charges'], undefined);
  assert.deepEqual(run({ status: 'Released' }).by, {}); assert.deepEqual(run({ cleared: true, costs: [cost('Duty', 90)] }).by, { [BOOKED_ONLY]: 90 });
});
test('what is missing is said, never guessed', () => {
  assert.deepEqual(run({ eta: null }).gaps, ['No ETA']); assert.equal(run({ eta: null }).on.EPA, null);
  assert.deepEqual(run({ etd: '2026-12-25' }).gaps, ['ETA is before the ship left']);
  assert.deepEqual(run({ container_spec: 'RIG', teu: 1, cif_value: null }).gaps, ['Container sizes not known', 'CIF value missing']);
  assert.deepEqual(shipDate({ service_type: 'Export', eta: null, etd: '2026-12-08' }), { on: '2026-12-08' });
});
test('container sizes', () => {
  for (const [s, teu, n20, n40] of [['1 X 40HC', 2, 0, 1], ['25 X20FT', 25, 25, 0], ['12 X40', 24, 0, 12], ['2', 4, 0, 2], ['4', 4, 4, 0], ["1 x 20'", 1, 1, 0]] as const) assert.deepEqual(boxesOf(s, teu), { n20, n40 }, s);
  assert.equal(boxesOf('TRUCK', 0), null); assert.equal(boxesOf(null, null), null); assert.equal(boxesOf('1', 0), null);
  assert.deepEqual(boxesOf(null, null, ['40HC', '20GP']), { n20: 1, n40: 1 }); assert.deepEqual(boxesOf('4 x 40', 8, ['40HC']), { n20: 0, n40: 4 });
});
test('weeks and months hold every payment once', () => {
  assert.equal(monday('2026-12-31'), '2026-12-28'); assert.equal(monday('2026-12-28'), '2026-12-28'); assert.equal(monday('2027-01-03'), '2026-12-28');
  const items = forecast([file(), file({ eta: '2027-03-20' })], a, rate).items;
  for (const by of ['week', 'month'] as const) { const p = periods(by, '2026-12-31', items, 4); assert.equal(p.filter((x) => x.now).length, 1);
    assert.equal(p.reduce((t, x) => t + total(items.filter((i) => i.on! >= x.from && i.on! <= x.to)), 0), total(items)); }
  assert.deepEqual(periods('month', '2026-12-31', [], 4).map((p) => [p.from, p.to]), [['2026-11-01', '2026-11-30'], ['2026-12-01', '2026-12-31'], ['2027-01-01', '2027-01-31'], ['2027-02-01', '2027-02-28']]);
});
test('aging', () => {
  const s = (x: object) => aged({ service_type: 'Import', status: 'New', created_at: '2026-10-01T00:00:00Z', pre_alert_on: '2026-10-01', opened_on: null, eta: null, etd: null, ata: null, last_activity_at: '2026-12-01T08:00:00Z', operation_date: null, cleared_on: null, delivered_at: null, invoiced_at: null, invoice_sent_on: null, closed_at: null, ...x } as Facts, '2026-12-31').map((r) => [r.kind, r.days, r.basis]);
  assert.deepEqual(s({}), [['clear', 91, 'Came in'], ['idle', 30, 'Last activity']]);
  assert.deepEqual(s({ eta: '2026-12-01' })[0], ['clear', 30, 'Expected']); assert.deepEqual(s({ eta: '2026-12-01', ata: '2026-11-30' })[0], ['clear', 31, 'Arrived']);
  assert.deepEqual(s({ eta: '2027-01-20' }), [['idle', 30, 'Last activity']]); assert.equal(s({ eta: '2026-01-12', etd: '2026-12-01' })[0]![1], 91);
  assert.deepEqual(s({ cleared_on: '2026-11-01', status: 'Invoicing Pending' })[0], ['invoice', 60, 'Finished']);
  assert.deepEqual(s({ cleared_on: '2026-10-11', invoiced_at: '2026-10-22T00:00:00Z', status: 'Invoiced' }), [['close', 70, 'Invoiced']]); assert.deepEqual(s({ status: 'Closed' }), []);
  assert.deepEqual([0, 30, 31, 60, 61, 90, 91, 400].map(bandOf), ['0', '0', '31', '31', '61', '61', '91', '91']);
});
