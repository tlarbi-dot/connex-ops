import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assumptions } from '../src/lib/forecast';
import { demurrage, demurrageCost, levelOf, type DmFile } from '../src/lib/demurrage';

// Made-up levels: 10 a day for 3 days, then 20 for 4 days, then 50.
const levels = { rate1: 10, days1: 3, rate2: 20, days2: 4, rate3: 50, currency: 'USD', clear: 5 };
const a = assumptions({ 'forecast.assumptions': { standard: ['Demurrages'], clients: [{ name: 'Pays itself', on: [] }], demurrage: levels } });
const file = (x: Partial<DmFile> = {}): DmFile => ({ id: 'f', file_ref: 'F1', customer_id: 'c', customer_name: 'One', service_type: 'Import', status: 'New', mode: 'Sea', eta: '2026-12-01', etd: null, ata: null, free_days: null, container_spec: '2 x 40', teu: 4, cleared: false, line_paid_on: null, terminal_paid_on: null, cif_value: null, sizes: [], costs: [], boxes: [], ...x });
const run = (x: Partial<DmFile> = {}, today = '2026-12-10') => demurrage([file(x)], a, () => 2, 7, today);

test('the levels follow each other', () => {
  assert.deepEqual([-2, 0, 1, 3, 4, 7, 8, 10].map((d) => demurrageCost(d, levels)), [0, 0, 10, 30, 50, 110, 160, 260]);
  assert.deepEqual([0, 1, 3, 4, 7, 8].map((d) => levelOf(d, levels)), [0, 1, 1, 2, 2, 3]);
});
test('per container, in GHS, until the day it leaves', () => {
  const r = run().rows[0]!;   // free until 08/12; two days over; planned 06/12 has passed, so it leaves 15/12, seven days over
  assert.deepEqual([r.freeUntil, r.sure, r.count, r.over, r.level, r.soFar, r.nextDay, r.leaves, r.forecast], ['2026-12-08', false, 2, 2, 1, 80, 40, '2026-12-15', 440]);
  assert.deepEqual(run().items.map((i) => [i.charge, i.amount, i.on]), [['Demurrages', 440, '2026-12-15']]);
});
test('the real dates and free days win', () => {
  assert.deepEqual([run({ ata: '2026-12-03' }).rows[0]!.freeUntil, run({ ata: '2026-12-03' }).rows[0]!.sure], ['2026-12-10', true]);
  assert.equal(run({ free_days: 2 }).rows[0]!.freeUntil, '2026-12-03');
  const r = run({ boxes: [{ arrived: '2026-12-02', free: 1, out: false }, { arrived: '2026-12-02', free: 1, out: true }] }).rows[0]!;
  assert.deepEqual([r.count, r.freeUntil, r.over, r.sure], [1, '2026-12-03', 7, true]);
});
test('who has none', () => {
  for (const x of [{ service_type: 'Export' }, { mode: 'Air' }, { cleared: true }, { status: 'Released' as const }, { customer_name: 'Pays itself' }, { eta: '2027-02-01' }, { costs: [{ category: 'Demurrage', text: '', left: 5, deadline: null, state: 'To pay' as const }] }])
    assert.deepEqual(run(x).rows, [], JSON.stringify(x));
  assert.deepEqual(run({ eta: null }).gaps.map((g) => g.why), ['No ETA']); assert.deepEqual(run({ container_spec: 'RIG', teu: 1 }).gaps.map((g) => g.why), ['Number of containers not known']);
  assert.deepEqual(run({ eta: '2026-12-05' }).rows.map((r) => [r.level, r.forecast]), [[0, 0]]);   // free time ends within a week, leaves in time
  assert.deepEqual(demurrage([file()], assumptions({}), () => 1, 7, '2026-12-10').rows, []);
});
