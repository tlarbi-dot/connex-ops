import test from 'node:test';
import assert from 'node:assert/strict';
import { extract, findDate, toNumber, toPage, validAwb, validContainer, type Page } from '../src/lib/intake/extract.ts';
import { combine, groupPapers, matchCustomer, sameCustomer, nameScore, type Paper } from '../src/lib/intake/match.ts';
import { readXlsx, writeXlsx, excelDate } from '../src/lib/xlsx.ts';
import { fmtDate, fmtDateTime, showDateTime, toIsoDate, toIsoDateTime } from '../src/lib/format.ts';
import { converter } from '../src/lib/metrics.ts';
import { x, xMoney } from '../src/lib/cells.ts';
import { permitsOf } from '../src/lib/permits.ts';
import { specTeu, lineName } from '../src/lib/register.ts';

const read = (text: string, name = 'file.pdf') => extract([toPage(text)], name);
const paper = (id: string, path: string, text: string): Paper => ({ id, path, name: path.split('/').pop()!, ...read(text, path) });

const BL = `MSC   MEDITERRANEAN SHIPPING COMPANY S.A.        BILL OF LADING No.  MEDUXY466014
SHIPPER:                                          CARRIER'S AGENT
Sample Mills NV
Harbour road 12, Antwerp
CONSIGNEE:
SAMPLE FOODS GHANA LIMITED
P.O. Box 100, Tema
NOTIFY PARTIES:
SAME AS CONSIGNEE
VESSEL AND VOYAGE NO        PORT OF LOADING        PORT OF DISCHARGE
MSC SAMPLE / XA123R         Antwerp, Belgium       TEMA, GHANA
Container Numbers, Seal Numbers and Marks      Description of Packages and Goods      Gross Cargo Weight
MSCU1234566  40' HIGH CUBE                     500 CARTONS OF FROZEN FISH             24,500.000 kgs
Seal Number: EU12345678                        HS CODE 0303.55
TGHU7654320  40' HIGH CUBE                     480 CARTONS                            23,100.000 kgs
Seal Number: EU12345679
Total Gross Weight: 47,600.000 kgs             Total Items: 980
SHIPPED ON BOARD DATE  12-Nov-2026`;
const ASSESS = `GHANA REVENUE AUTHORITY - CUSTOMS DIVISION
NOTICE OF ASSESSMENT
Declaration No:  41126991461
Assessment Date:  03/12/2026
Importer:  Sample Foods Ghana Ltd
B/L No:  MEDUXY466014
Import Duty   GHS 45,000.00
Total Amount Payable:  GHS 123,456.78`;

test('check digits', () => {
  assert.ok(validContainer('CSQU3054383')); assert.ok(!validContainer('CSQU3054384')); assert.ok(!validContainer('MEDUXX46601'));
  assert.ok(validAwb('020-12345675')); assert.ok(!validAwb('020-12345676'));
});
test('dates are read day first; impossible ones are refused', () => {
  assert.equal(findDate('03/12/2026'), '2026-12-03'); assert.equal(findDate('12-Nov-2026'), '2026-11-12'); assert.equal(findDate('NOV 12, 2026'), '2026-11-12');
  assert.equal(findDate('2026-11-12'), '2026-11-12'); assert.equal(findDate('12/25/2026'), '2026-12-25'); assert.equal(findDate('31/02/2026'), null); assert.equal(findDate('5.11.26'), '2026-11-05'); assert.equal(findDate('BL 275892958'), null);
});
test('numbers in both styles', () => { assert.equal(toNumber('47,600.000'), 47600); assert.equal(toNumber('12.500,50'), 12500.5); assert.equal(toNumber('123,456.78'), 123456.78); });

test('ocean bill of lading', () => {
  const x = read(BL);
  assert.equal(x.type, 'Bill of Lading'); assert.ok(x.sure);
  const f = x.fields;
  assert.equal(f.bl_or_awb_no, 'MEDUXY466014'); assert.equal(f.consignee, 'SAMPLE FOODS GHANA LIMITED'); assert.equal(f.shipper, 'Sample Mills NV');
  assert.equal(f.vessel_or_flight, 'MSC SAMPLE'); assert.equal(f.voyage, 'XA123R'); assert.match(f.port_of_loading!, /Antwerp/); assert.match(f.port_of_discharge!, /tema/i);
  assert.equal(f.shipping_line_or_airline, 'MSC'); assert.equal(f.etd, '2026-11-12'); assert.equal(f.weight_kg, 47600); assert.deepEqual(f.hs_codes, ['030355']); assert.match(f.cargo_description!, /FROZEN FISH/);
  assert.deepEqual(x.containers.map((c) => [c.no, c.size, c.seal]), [['MSCU1234566', '40HC', 'EU12345678'], ['TGHU7654320', '40HC', 'EU12345679']]);
});
test('customs assessment', () => {
  const x = read(ASSESS);
  assert.equal(x.type, 'Assessment'); assert.equal(x.fields.declaration_no, '41126991461'); assert.equal(x.fields.amount, 123456.78); assert.equal(x.fields.amount_currency, 'GHS'); assert.equal(x.fields.date, '2026-12-03'); assert.equal(x.fields.bl_or_awb_no, 'MEDUXY466014');
});
test('invoice, packing list, air waybill, receipt and unknown papers', () => {
  const i = read('COMMERCIAL INVOICE\nInvoice No: 2026-114   Date: 01/11/2026\nSeller: Sample Mills NV\nBuyer: Sample Foods Ghana Ltd\nDescription of goods     Quantity\nFrozen fish     980 cartons');
  assert.equal(i.type, 'Commercial Invoice'); assert.equal(i.fields.consignee, 'Sample Foods Ghana Ltd'); assert.equal(i.fields.bl_or_awb_no, undefined);
  assert.equal(read('PACKING LIST\nInvoice No: 114').type, 'Packing List');
  const a = read('AIR WAYBILL\n020 - 1234 5675\nShipper: Sample Pharma GmbH\nAirport of departure: Frankfurt\nAirport of destination: Accra\nFlight: LH566');
  assert.equal(a.type, 'AWB'); assert.equal(a.fields.bl_or_awb_no, '020-12345675'); assert.equal(a.fields.shipping_line_or_airline, 'Lufthansa Cargo'); assert.equal(a.fields.vessel_or_flight, 'LH566');
  assert.equal(read('OFFICIAL RECEIPT\nReceived from Sample Foods\nAmount paid GHS 500.00').type, 'Receipt');
  const o = read('Dear team,\nplease see attached.\nRegards', 'note.txt'); assert.equal(o.type, 'Other'); assert.deepEqual(o.fields, {});
  assert.equal(read('', 'Packing_List_114.pdf').type, 'Packing List');
});
test('a wrong container number is left out, a common misreading is put right', () => {
  assert.deepEqual(read('Container CSQU3054384 40HC').containers, []); assert.equal(read('Container CSQU 3O54383 40HC').containers[0]?.no, 'CSQU3054383');
});
test('values under a boxed label use the column', () => {
  const page: Page = [[{ x0: 20, x1: 120, t: 'Vessel' }, { x0: 200, x1: 300, t: 'Voyage No.' }, { x0: 400, x1: 480, t: 'B/L No.' }], [{ x0: 20, x1: 140, t: 'MAERSK SAMPLE' }, { x0: 200, x1: 240, t: '645W' }, { x0: 400, x1: 470, t: '275892958' }]];
  const f = extract([page], 'x.pdf').fields; assert.equal(f.vessel_or_flight, 'MAERSK SAMPLE'); assert.equal(f.voyage, '645W'); assert.equal(f.bl_or_awb_no, '275892958'); assert.equal(f.shipping_line_or_airline, 'MAERSK');
});

test('papers are sorted into shipments', () => {
  const inv = 'COMMERCIAL INVOICE\nInvoice No: 7';
  const other = BL.replaceAll('MEDUXY466014', 'MEDUZZ990011').replace('MSCU1234566', 'CSQU3054383').replace('TGHU7654320', 'MSKU1234565');
  // one folder per shipment, duty paper elsewhere but with the same BL
  let g = groupPapers([paper('1', 'All/A/bl.pdf', BL), paper('2', 'All/A/inv.pdf', inv), paper('3', 'All/B/bl.pdf', other), paper('4', 'All/B/inv.pdf', inv), paper('5', 'All/duty.pdf', ASSESS)]);
  assert.deepEqual(g.map((x) => x.map((p) => p.id).sort().join('')).sort(), ['125', '34']);
  // everything loose in one folder with two BLs: papers without a number stay apart for a person to place
  g = groupPapers([paper('1', 'In/a.pdf', BL), paper('2', 'In/b.pdf', other), paper('3', 'In/inv.pdf', inv)]);
  assert.equal(g.length, 3);
});
test('one shipment from several papers', () => {
  const c = combine([paper('1', 'A/bl.pdf', BL), paper('2', 'A/duty.pdf', ASSESS)]);
  assert.equal(c.service, 'Import'); assert.equal(c.mode, 'Sea'); assert.equal(c.found.declaration_no!.from, 'duty.pdf'); assert.equal(c.found.boe_assessed_on!.value, '2026-12-03'); assert.equal(c.duty!.amount, 123456.78); assert.equal(c.containers.length, 2);
  assert.equal(combine([paper('1', 'a.pdf', 'BILL OF LADING\nPort of loading: Tema, Ghana\nPort of discharge: Antwerp')]).service, 'Export');
});
test('customer names', () => {
  const list = [{ id: 'a', name: 'Sample Foods Ltd', aliases: [] }, { id: 'b', name: 'Sample Agro Ltd', aliases: ['AGRO SAMPLE TRADING'] }];
  assert.deepEqual(matchCustomer('SAMPLE FOODS GHANA LIMITED', list), { id: 'a', sure: true }); assert.deepEqual(matchCustomer('Agro Sample Trading', list), { id: 'b', sure: true });
  assert.equal(matchCustomer('Sample', list), null); assert.equal(matchCustomer('Other Company', list), null); assert.ok(nameScore('Total', 'TotalSample') < 0.6);
});
test('the same customer is found again', () => {
  const list = [{ id: 'a', name: 'Sample Foods Ltd', aliases: ['SF TRADING'] }, { id: 'g', name: 'Ghana Enterprise', aliases: [] }];
  for (const n of ['sample foods', ' SAMPLE  FOODS Limited.', 'sf trading']) assert.equal(sameCustomer(n, list)?.id, 'a');
  assert.equal(sameCustomer('ghana enterprise', list)?.id, 'g');
  for (const n of ['Sample Foods Kumasi', 'Sample', 'Ghana Company']) assert.equal(sameCustomer(n, list), undefined);
});
test('Excel files written here can be read back', () => {
  const [s] = readXlsx(writeXlsx('Files', ['File', 'ETA', 'TEU'], [['CNX & <1>', '2026-11-12', 2.5], ['=1+1', null, 0]]));
  assert.equal(s!.name, 'Files'); assert.equal(s!.rows[1]![0], 'CNX & <1>'); assert.equal(excelDate(s!.rows[1]![1]!), '2026-11-12'); assert.equal(s!.rows[1]![2], 2.5); assert.equal(s!.rows[2]![0], '=1+1');
});
test('register helpers', () => { assert.equal(specTeu('1 X 20FT, 5 X 40HC'), 11); assert.equal(specTeu('2 vehicles'), 0); assert.equal(lineName('hapag lloyd'), 'HAPAG-LLOYD'); });

test('every date reads DD/MM/YYYY and is typed day first', () => {
  assert.equal(fmtDate('2027-01-05'), '05/01/2027');
  assert.equal(fmtDate(null), '—');
  assert.equal(fmtDateTime('2027-01-05T09:07:00+00:00'), '05/01/2027, 09:07');
  assert.equal(toIsoDate('05/01/2027'), '2027-01-05');
  assert.equal(toIsoDate('5/1/27'), '2027-01-05');
  assert.equal(toIsoDate('2027-01-05'), '2027-01-05');
  for (const bad of ['31/02/2027', '01/13/2027', '12/0', 'tomorrow', '', '05/01/0027']) assert.equal(toIsoDate(bad), null, bad);
  assert.equal(toIsoDateTime('05/01/2027 9:30'), '2027-01-05T09:30');
  assert.equal(toIsoDateTime('2027-01-05T09:30'), '2027-01-05T09:30');
  assert.equal(toIsoDateTime('05/01/2027'), null);
  assert.equal(toIsoDateTime('05/01/2027 25:00'), null);
  assert.equal(showDateTime('2027-01-05T09:30'), '05/01/2027 09:30');
  assert.equal(showDateTime('2027-01-05T09:30:00+00:00'), '05/01/2027 09:30');
});

test('a list goes to Excel with real dates, times and amounts, whatever its name', () => {
  const [s] = readXlsx(writeXlsx("Costs CNX/2026/0001: what's [new]", ['Day', 'When', 'Amount', 'Text'], [['2027-01-05', '2027-01-05T12:00', 1234.56, '=1+1 & <b>'], [null, null, null, null]]));
  assert.ok(!/[\[\]:*?/\\']/.test(s!.name) && s!.name.length <= 31, s!.name);
  assert.equal(excelDate(s!.rows[1]![0]!), '2027-01-05');
  assert.equal(Number(s!.rows[1]![1]) % 1, 0.5);
  assert.deepEqual(s!.rows[1]!.slice(2), [1234.56, '=1+1 & <b>']);
});

test('a record is converted at its own exchange rate', () => {
  const ghs = converter({ fx_to_ghs: { USD: 20 } }, 'GHS'), usd = converter({ fx_to_ghs: { USD: 20 } }, 'USD');
  assert.equal(ghs(100, 'USD', 15), 1500);
  assert.equal(ghs(100, 'USD'), 2000);
  assert.equal(usd(100, 'USD', 15), 100);
  assert.equal(usd(100, 'GHS', 1), 5);
  assert.deepEqual(JSON.parse(xMoney(100, 'USD', 15.5)['data-more']!), { Currency: 'USD', 'Exchange rate': 15.5, 'Amount in GHS': 1550 });
  assert.equal(x('2027-01-05T09:30:00+00:00')['data-x'], '"2027-01-05T09:30"');
});

test('a file from before the permit list shows its dates for every permit', () => {
  const f = { permits: null, permit_agencies: 'GSA, idf / GSA', permits_applied_on: '2026-11-30', permits_approved_on: '2026-12-01', permit_status: 'Approved' };
  assert.deepEqual(permitsOf(f), [{ name: 'GSA', submitted_on: '2026-11-30', approved_on: '2026-12-01' }, { name: 'IDF', submitted_on: '2026-11-30', approved_on: '2026-12-01' }]);
  assert.equal(permitsOf({ ...f, permit_status: 'Partially Approved' })[0]!.approved_on, null);
  assert.deepEqual(permitsOf({ ...f, permits: [{ name: 'EPA', submitted_on: null, approved_on: null }] }).map((p) => p.name), ['EPA']);
  assert.deepEqual(permitsOf({ ...f, permit_agencies: null }), []);
});

test('a month counts what came in and what was done, and compares the same days', async () => {
  const { monthStats, monthsOf, byCustomer, shiftMonth, growth, shortMoney } = await import('../src/lib/monthly.ts');
  const { targets } = await import('../src/lib/sla.ts');
  const f = (o: object) => ({ customer_id: 'a', customer_name: 'A', pre_alert_on: null, opened_on: null, created_at: '2026-12-01T00:00:00Z', cleared_on: null, invoiced_at: null, delivered_at: null, ata: null, trucks_received_on: null, trucks_requested_on: null, teu: 1, revenue: null, cost: null, currency: 'USD', fx_rate: 10, ...o }) as never;
  const rows = [
    f({ pre_alert_on: '2026-11-05', revenue: 100, cost: 60, ata: '2026-12-01', cleared_on: '2026-12-05' }), f({ pre_alert_on: '2026-11-28', revenue: 300, cost: 90 }),
    f({ pre_alert_on: '2026-12-02', revenue: 1000, cost: 400, currency: 'GHS', fx_rate: 1, customer_id: 'b', customer_name: 'B' }), f({ pre_alert_on: '2026-12-03', revenue: 50 }), f({ pre_alert_on: '2027-02-01' })];
  const conv = converter({ fx_to_ghs: { USD: 10 } }, 'USD'), cfg = targets({}), at = (r: never[], k: string, d?: number) => monthStats(r, k, conv, cfg, undefined, d);
  const dec = at(rows, '2026-12'), nov = at(rows, '2026-11');
  assert.deepEqual([dec.files.length, dec.revenue, dec.cost, dec.profit, dec.noCost, dec.cleared.length, dec.arrivalToClear.avg, dec.customers], [2, 150, 40, 110, 1, 1, 4, 2]);
  assert.deepEqual([nov.revenue, Math.round(nov.margin! * 10) / 10, nov.cleared.length], [400, 62.5, 0]);
  assert.equal(at(rows, '2026-11', 10).revenue, 100);
  assert.deepEqual(byCustomer(rows, (r) => at(r as never[], '2026-12')).map((c) => [c.name, c.files.length, c.cleared.length]), [['B', 1, 0], ['A', 1, 1]]);
  assert.deepEqual(monthsOf(rows, '2026-12-30'), ['2026-12', '2026-11']);
  assert.equal(shiftMonth('2026-01', -1), '2025-12'); assert.equal(growth(5, 0), null); assert.equal(shortMoney(-1_250_000, 'USD'), '−$1.3M');
});

test('a file that is not cleared moves to the next month, and the two sides add up', async () => {
  const { movement, outlook, monthStats } = await import('../src/lib/monthly.ts');
  const { completedOn } = await import('../src/lib/metrics.ts');
  const { targets } = await import('../src/lib/sla.ts');
  const f = (o: object) => ({ customer_id: 'a', customer_name: 'A', status: 'New', operation_date: null, pre_alert_on: null, opened_on: null, created_at: '2026-12-01T00:00:00Z', cleared_on: null, invoiced_at: null, invoice_sent_on: null, closed_at: null, delivered_at: null, ata: null, eta: null, trucks_received_on: null, trucks_requested_on: null, teu: 2, revenue: 100, cost: 40, currency: 'USD', fx_rate: 10, ...o }) as never;
  const inDec = f({ pre_alert_on: '2026-11-05', cleared_on: '2026-12-05', status: 'Released' }), late = f({ pre_alert_on: '2026-12-20', cleared_on: '2026-12-31', operation_date: '2027-01-02' });
  const open = f({ pre_alert_on: '2026-12-02', eta: '2027-01-09', revenue: null }), byInvoice = f({ pre_alert_on: '2026-11-01', status: 'Invoiced', invoiced_at: '2026-11-20T10:00:00Z' });
  const typo = f({ pre_alert_on: '2026-11-10', cleared_on: '2025-10-01' }), rows = [inDec, late, open, byInvoice, typo];
  assert.deepEqual(rows.map(completedOn), ['2026-12-05', '2027-01-02', null, '2026-11-20', '2026-11-10']);
  const n = (k: string) => { const m = movement(rows, k); assert.equal(m.worked.length, m.done.length + m.movesOn.length); return [m.forward, m.cameIn, m.done, m.movesOn, m.invoiced].map((x) => x.length); };
  assert.deepEqual([n('2026-11'), n('2026-12'), n('2027-01')], [[0, 3, 2, 1, 1], [1, 2, 1, 2, 0], [2, 0, 1, 1, 0]]);
  const conv = converter({ fx_to_ghs: { USD: 10 } }, 'USD'), o = outlook(rows, '2026-12', '2026-12-30', conv);
  assert.deepEqual([o.moving, o.fresh.files, o.months, o.total.files, o.arriving.length, o.noPrice, o.toInvoice.length], [{ files: 2, teu: 4, revenue: 100 }, 3, 1, 5, 1, 1, 2]);
  assert.equal(monthStats(rows, '2026-12', conv, targets({}), undefined, 31, 'done').revenue, 100);
});
