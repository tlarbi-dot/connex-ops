import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxLabel, gateOf, joinIcums, readIcums, sameBl, sameValue } from '../src/lib/icums';

// The layout of a copied ICUMS page, with made-up numbers.
const head = (x: Record<string, string> = {}) => {
  const v: Record<string, string> = { 'Current Status': 'cleared UCL', 'Vessel Name(Flight) / Voyage No.': 'TEST STAR / 12W', 'Estimated Date of Arrival': '03/11/2026', 'Port of Loading': '[BEANR] Antwerpen', 'Port of Discharge': '[GHTEM] Tema',
    Forwarder: '', Package: '1,980 BG', 'Gross Weight': '50,985.50 KG', 'D/O No.': 'DO2600000001 29/11/2026 [Validity]\n30/11/2026 [Demurrage]', 'Actual Date of Arrival': '09/11/2026 04:14:00', ...x };
  return `Reset Search\nBL Number\nCargo Reference No.\n[ S ] 26TST000001-0001\nBL(AWB) No.\n100200300\n${Object.entries(v).map(([k, a]) => (a ? `${k}\n${a}` : k)).join('\n')}\nList\nTracking List\nContainer List (2)\n`;
};
const event = (n: number, what: string, at: string, no = '') => `${n}\t${what} \tWTTMA1\t10 BG\t\t\n${at}\tTERMINAL\t5.00 KG\t\t${no}\n`;
const story = event(6, 'cleared UCL', '30/12/2026 11:28', 'C0001L07') + event(5, 'Be registered with UCL', '29/12/2026 01:36') + event(4, 'BOE Declaration Receipt', '13/11/2026 10:19', '71120000002')
  + event(3, 'BOE Declaration Assesment', '12/11/2026 17:33', '71120000002') + event(2, 'BOE Declaration Submitted', '11/11/2026 10:33', '71120000002') + event(1, 'BOE Declaration Submitted', '08/11/2026 09:00', '71120000001');
const boxes = 'Container/Chassis No.\tSize\tType\tSeal #1\nTSTU1234567\u00a0\t45G1\tC\t4062821\t\t\tN\nTSTU7654321 \t22G1\tC\t\t\t\tN\n';

test('the boxes of a result', () => {
  const r = readIcums(head() + story)!;
  assert.equal(r.status, 'cleared UCL'); assert.equal(r.demurrage, '2026-11-30'); assert.equal(r.listed, 2);
  assert.deepEqual(r.boxes, { bl_or_awb_no: '100200300', vessel_or_flight: 'TEST STAR', voyage: '12W', port_of_loading: 'Antwerpen', port_of_discharge: 'Tema', eta: '2026-11-03', ata: '2026-11-09', packages: '1980', weight_kg: '50985.5',
    declaration_no: '71120000002', boe_submitted_on: '2026-11-11', boe_assessed_on: '2026-11-12', do_no: 'DO2600000001', do_valid_until: '2026-11-29', ucl_on: '2026-12-29', ucl_cleared_on: '2026-12-30' });
});
test('nothing is made up when ICUMS leaves a box empty', () => {
  const r = readIcums(head({ 'Actual Date of Arrival': '', 'D/O No.': '', 'Port of Loading': '', Package: '0 BG' }))!;
  for (const k of ['ata', 'do_no', 'do_valid_until', 'port_of_loading', 'packages', 'declaration_no', 'ucl_on'] as const) assert.equal(r.boxes[k], undefined, k);
  assert.equal(r.demurrage, null);
});
test('on the uncleared list again', () => {
  const r = readIcums(head() + event(9, 'Be registered with UCL', '31/12/2026 08:00') + story)!;
  assert.equal(r.boxes.ucl_on, '2026-12-31'); assert.equal(r.boxes.ucl_cleared_on, undefined);
});
test('containers come with the second copy', () => {
  const r = joinIcums(readIcums(head() + story), readIcums(head() + boxes)!);
  assert.deepEqual(r.containers, [{ no: 'TSTU1234567', size: '40HC', seal: '4062821' }, { no: 'TSTU7654321', size: '20GP', seal: '' }]);
  assert.equal(r.boxes.declaration_no, '71120000002');
});
test('other text is refused, Windows line ends are not', () => {
  assert.equal(readIcums('hello'), null); assert.equal(readIcums('BL(AWB) No.\nCurrent Status\nx'), null);
  assert.equal(readIcums((head() + story).replace(/\n/g, '\r\n'))!.boxes.boe_assessed_on, '2026-11-12');
});
test('the same BL and the same values', () => {
  assert.ok(sameBl('MAEU100200300', '100200300')); assert.ok(sameBl('100 200 300', '100200300'));
  assert.ok(!sameBl('100200301', '100200300')); assert.ok(!sameBl('9100200300', '100200300'));
  assert.ok(sameValue('weight_kg', '50985', '50985.00')); assert.ok(sameValue('port_of_loading', 'ANTWERPEN', 'Antwerpen')); assert.ok(!sameValue('eta', '2026-11-03', '2026-11-04'));
});
test('gate out is the day of clearance and of delivery', () => {
  const days = (s: string) => { const b = readIcums(head({ 'Current Status': 'Gate Out Confirm End' }) + s)!.boxes; return [b.cleared_on, b.delivered_at]; };
  const none = [undefined, undefined], out = event(8, 'Gate Out Confirm End', '05/12/2026 14:10');
  assert.deepEqual(days(story), none, 'no gate out in the history');
  assert.deepEqual(days(out + story), ['2026-12-05', '2026-12-05']);
  assert.deepEqual(days(event(9, 'Gate Out Confirm End', '07/12/2026 09:00') + out + story), ['2026-12-07', '2026-12-07'], 'the last container');
  assert.deepEqual(days(event(9, 'BOE Declaration Receipt', '09/12/2026 09:00', '71120000002') + out + story), ['2026-12-05', '2026-12-05'], 'something else after it');
  assert.deepEqual(days(out + event(7, 'Gate In Confirm End', '01/12/2026 09:00') + story), ['2026-12-05', '2026-12-05'], 'in, then out');
  assert.deepEqual(days(event(9, 'Gate In Confirm End', '06/12/2026 09:00') + out + story), none, 'back in');
  for (const w of ['Gate Out', 'GATE OUT', 'Gate-Out', 'Gate Out Confirm', 'Gate Out Confirmed End']) assert.deepEqual(days(event(8, w, '05/12/2026 14:10') + story), ['2026-12-05', '2026-12-05'], w);
  assert.deepEqual(days(event(9, 'Gate Out Confirm End', '06/12/2026 08:00') + event(8, 'Gate Out', '05/12/2026 14:10') + story), ['2026-12-06', '2026-12-06'], 'both: the newest');
  assert.deepEqual(days(event(8, 'Gate Out Submitted', '05/12/2026 14:10') + story), none, 'only asked for');
});
test('an export is done when it goes into the port', () => {
  const day = (s: string) => { const b = readIcums(head({ 'Current Status': 'Gate In Confirm End' }) + s, 'in')!.boxes; assert.equal(b.cleared_on, b.delivered_at); return b.cleared_on; };
  for (const w of ['Gate In', 'GATE IN', 'Gate-In', 'Gate In Confirm End', 'Gate In Confirmed End']) assert.equal(day(event(8, w, '05/12/2026 14:10') + story), '2026-12-05', w);
  assert.equal(day(event(8, 'Gate Out Confirm End', '05/12/2026 14:10') + story), undefined, 'a gate out does not count');
  assert.equal(day(event(9, 'Gate Out Confirm End', '09/12/2026 14:10') + event(8, 'Gate In Confirm End', '05/12/2026 14:10') + story), '2026-12-05', 'out after in');
  assert.equal(day(event(9, 'Gate In Confirm End', '06/12/2026 14:10') + event(8, 'Gate In Confirm End', '05/12/2026 14:10') + story), '2026-12-06', 'the last container');
  assert.equal(day(event(8, 'Gate In Submitted', '05/12/2026 14:10') + story), undefined);
  const g = (service_type: string, regime: string | null = null) => gateOf({ service_type, regime });
  assert.deepEqual([g('Export'), g('Export', 'Re-export'), g('Import'), g('Import', 'Warehousing'), g('Import', 'Transit'), g('Transport')], ['in', 'in', 'out', 'out', 'out', 'out']);
  assert.equal(boxLabel('cleared_on', 'in'), 'Customs cleared (gate in)'); assert.equal(boxLabel('eta', 'in'), 'ETA');
});
