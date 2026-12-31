import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Facts } from '../src/lib/facts';
import { briefing, finish, spanOf, spanStats, strangers, weeksOf } from '../src/lib/management';
import { monthStats } from '../src/lib/monthly';
import { targets } from '../src/lib/sla';

const cfg = targets({}), conv = (v: number | null | undefined) => v ?? 0, today = '2026-12-31';
let n = 0;
const file = (o: Partial<Facts>) => ({ id: `f${++n}`, file_ref: `CNX-IMP-2026-${String(n).padStart(4, '0')}`, service_type: 'Import', status: 'Clearance in Progress', customer_id: 'c1', customer_name: 'Secret Mining Ltd', teu: 2, containers: 0, currency: 'USD', fx_rate: 1, revenue: 1000, cost: 700,
  created_at: '2026-11-02T00:00:00Z', last_activity_at: '2026-12-30T00:00:00Z', assigned_officer_id: 'p1', assigned_officer_name: 'Ama Hidden', next_action: 'Call Kofi Private', ...o }) as Facts;
const rows = [
  file({ status: 'Invoiced', cleared_on: '2026-12-05', invoiced_at: '2026-12-06', ata: '2026-12-01' }), file({ status: 'Invoiced', cleared_on: '2026-12-28', invoiced_at: '2026-12-29', customer_id: 'c2', customer_name: 'Quiet Foods', revenue: 4000, cost: 1000 }),
  file({ status: 'Invoiced', cleared_on: '2026-11-20', invoiced_at: '2026-11-21' }), file({ ata: '2026-11-01', delay_reason: 'Blame Kwesi' }),
];
const staff = [{ id: 'p1', full_name: 'Ama Hidden', role: 'Officer' as const }, { id: 'p2', full_name: 'The Boss', role: 'Managing Director' as const }];
const brief = (key = '2026-12') => briefing(rows, spanOf(key, today)!, { conv, cur: 'USD', cfg, today, staff, actual: new Set() });

test('periods', () => {
  assert.deepEqual(spanOf('2026-12', '2026-12-10')!.before, { name: '1–10 November 2026', from: '2026-11-01', to: '2026-11-10' });
  assert.deepEqual(spanOf('2026-12', today)!.before, { name: 'November 2026', from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual([spanOf('2026-11', today)!.to, spanOf('2026-02', today)!.to, spanOf('2026-12-27', today)!.from, spanOf('2026-12-27', today)!.before.from], ['2026-11-30', '2026-02-28', '2026-12-21', '2026-12-14']);
  assert.deepEqual(['2027-01', '2026-13', '2026-12-28', '2027-01-03', '2026-02-31', 'x', ''].map((k) => spanOf(k, today)), Array(7).fill(null));
  assert.deepEqual(weeksOf(today, 2), ['2026-12-27', '2026-12-20']);
  assert.equal(weeksOf('2026-12-27', 1)[0], '2026-12-20', 'a Sunday is not over yet');
});
test('the same figures as the Monthly report', () => {
  for (const k of ['2026-11', '2026-12']) {
    const s = spanOf(k, today)!, a = spanStats(rows, s.from, s.to, conv, cfg), b = monthStats(rows, k, conv, cfg, undefined, 31, 'done');
    assert.deepEqual([a.files.length, a.cleared.length, a.invoiced.length, a.revenue, a.cost, a.margin, a.onTime, a.arrivalToClear], [b.files.length, b.cleared.length, b.invoiced, b.revenue, b.cost, b.margin, b.onTime.pct, b.arrivalToClear.avg]);
  }
});
test('no name, file number or typed text leaves the app', () => {
  for (const k of ['2026-12', '2026-12-27']) {
    const sent = JSON.stringify(brief(k).data);
    for (const s of ['Secret', 'Quiet', 'Hidden', 'Boss', 'Kofi', 'Kwesi', 'CNX-', '"c1"', '"p1"', '"f1"']) assert.ok(!sent.includes(s), `${s} in ${sent}`);
    assert.ok(sent.includes('Customer A') && sent.includes('Officer 1'));
  }
});
test('names come back, odd numbers and codes are reported', () => {
  const b = brief(), top = Object.entries(b.names).find(([, v]) => v === 'Quiet Foods')![0], me = Object.entries(b.names).find(([, v]) => v === 'Ama Hidden')![0];
  const r = finish({ headline: `${top}’s revenue was USD 4,000.`, summary: 'Margin was 66%.', good: ['File 1 is open.', ''], concerns: ['Customer ZZ lost 98,765.'], actions: [{ what: 'Clear File 1', why: 'It is late.', owner: me, days: 3 }, { what: '', why: '', owner: '', days: 1 }] }, b, staff, today)!;
  assert.equal(r.headline, 'Quiet Foods’s revenue was USD 4,000.');
  assert.deepEqual([r.good, r.actions.length, r.actions[0]!.what, r.actions[0]!.owner, r.actions[0]!.owner_id, r.actions[0]!.due], [['CNX-IMP-2026-0004 is open.'], 1, 'Clear CNX-IMP-2026-0004', 'Ama Hidden', 'p1', '2027-01-03']);
  assert.match(r.check[0]!, /98,765/); assert.doesNotMatch(r.check[0]!, /4,000|66/); assert.match(r.check[1]!, /Customer ZZ/);
  assert.equal(finish({ headline: 'x' }, b, staff, today), null); assert.equal(finish(null, b, staff, today), null);
});
test('rounded numbers count as known', () => {
  assert.deepEqual(strangers('USD 45k, 1.2 million, 45,120 and 12.3%', { a: 45120, b: 1210000, c: 12.34 }), []);
  assert.deepEqual(strangers('USD 46k and 7', { a: 45120 }), ['46k', '7']);
});
