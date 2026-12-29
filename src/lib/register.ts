import { fmtDate } from './format';
import { excelDate, readXlsx, type Cell } from './xlsx';
import { STAGES, type Stage } from './constants';
import type { Json, TablesInsert } from './database.types';

/** Reads the Excel Master Shipment Register: sheet "MASTER SHIPMENT", headings on row 2. */
const C = {
  type: 0, status: 1, id: 2, preAlert: 3, opsDate: 4, consignee: 5, shipper: 6, commodity: 7, bl: 8, spec: 9, teu: 10,
  line: 11, vessel: 12, etd: 13, eta: 14, ata: 15, permitType: 16, permitApplied: 17, permitApproved: 18, permitStatus: 19,
  exApplied: 20, exApproved: 21, exStatus: 22, rem1: 23, boeNo: 24, boeSub: 25, boeAss: 26, boeStatus: 27, duty: 29,
  lineReq: 30, linePaid: 31, rem2: 32, truckReq: 33, truckRec: 34, truckDelay: 35, rem3: 36, cleared: 37, officer: 40,
  invoiced: 41, invSent: 42, rem4: 44, closed: 45, rem5: 46, revenue: 47, cost: 48,
} as const;

export interface RegisterRow {
  registerNo: string;
  customer: string;
  officer: string | null;
  file: Omit<TablesInsert<'shipments'>, 'customer_id' | 'file_ref'>;
}
export interface Register { rows: RegisterRow[]; rateCards: Map<string, Json>; warnings: string[] }

const text = (v: Cell | undefined): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return !s || /^#(VALUE!|REF!|N\/A)$/.test(s) ? null : s;
};
const num = (v: Cell | undefined): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const title = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const tidy = (s: string) => s.toUpperCase().replace(/\s+/g, ' ').trim();

export function lineName(s: string | null): string | null {
  if (!s) return null;
  const u = tidy(s);
  if (u === 'NONE') return null;
  if (/HAPAG/.test(u)) return 'HAPAG-LLOYD';
  if (/MAERSK/.test(u)) return 'MAERSK';
  if (/^CMA/.test(u)) return 'CMA CGM';
  return u;
}
const customerName = (s: string | null) => (s && tidy(s)) || null;

/** "2 x 40", "1 X 20FT, 5 X 40HC" to TEU. */
export function specTeu(spec: string | null): number {
  return [...(spec ?? '').matchAll(/(\d{1,3})\s*[xX×]\s*(20|40|45)/g)].reduce((t, m) => t + Number(m[1]) * (m[2] === '20' ? 1 : 2), 0);
}

/** The register's own status, when it is further along than the dates show. */
const STATUS: Record<string, Stage> = {
  documentation: 'Documentation in Progress', 'shipping line': 'Assessment Completed', terminal: 'Clearance in Progress', 'gate opening': 'Clearance in Progress', 'under customs exam': 'Clearance in Progress',
  'customs cleared': 'Released', proforma: 'Invoicing Pending', invoiced: 'Invoiced', closed: 'Closed',
};
function stageOf(f: RegisterRow['file'], status: string | null): Stage {
  const byDate: [unknown, Stage][] = [[f.closed_at, 'Closed'], [f.invoiced_at, 'Invoiced'], [f.cleared_on, 'Released'], [f.duty_paid_on && f.line_paid_on, 'Release Pending'], [f.duty_paid_on, 'Clearance in Progress'],
    [f.boe_assessed_on, 'Assessment Completed'], [f.boe_submitted_on ?? f.permits_applied_on ?? f.permits_approved_on, 'Documentation in Progress']];
  const a = byDate.find(([d]) => d)?.[1] ?? 'New';
  const b = STATUS[(status ?? '').trim().toLowerCase()] ?? 'New';
  return STAGES.indexOf(b) > STAGES.indexOf(a) ? b : a;
}

const pick = <T extends string>(v: string | null, list: readonly T[]): T | null => list.find((x) => x.toLowerCase() === v?.toLowerCase()) ?? null;
const PERMIT = ['Submitted', 'Approved', 'Partially Approved', 'Query', 'Rejected', 'N/A'] as const;
const BOE = ['Submitted', 'Classification', 'Assessed', 'Post Entry', 'Correction Query', 'Appeal', 'Valuation', 'Risk Selectivity/Verification'] as const;

export function readRegister(bytes: Uint8Array, today = new Date().toISOString().slice(0, 10)): Register {
  const book = readXlsx(bytes);
  const sheet = book.find((s) => s.name.trim().toUpperCase() === 'MASTER SHIPMENT');
  if (!sheet) throw new Error('This workbook has no "MASTER SHIPMENT" sheet.');
  const warnings: string[] = [];
  const rows: RegisterRow[] = [];
  const seen = new Set<string>();

  for (const r of sheet.rows.slice(2)) {
    const id = text(r[C.id]);
    if (!id || !/^\d+$/.test(id)) continue;
    const warn = (m: string) => warnings.push(`File ${id}: ${m}`);
    if (seen.has(id)) { warn('is in the register twice; the first row was used'); continue; }
    seen.add(id);
    const customer = customerName(text(r[C.consignee]));
    if (!customer) { warn('has no consignee, left out'); continue; }

    /** A date, or null with a warning when the cell holds something else or cannot be true. */
    const date = (i: number, label: string, past = true): string | null => {
      const raw = r[i];
      if (raw === null || raw === undefined || raw === '' || raw === 0) return null;
      const d = excelDate(raw);
      if (!d || d < '2020-01-01' || d > '2030-12-31') {
        if (typeof raw === 'number' || /\d/.test(String(raw))) warn(`${label} holds “${raw}”, which is not a date; left empty`);
        return null;
      }
      if (past && d > today) { warn(`${label} is ${fmtDate(d)}, in the future; left empty`); return null; }
      return d;
    };

    const type = (text(r[C.type]) ?? 'Sea Import').trim();
    const spec = text(r[C.spec]);
    const teu = specTeu(spec) || num(r[C.teu]) || 0;
    if (spec && !specTeu(spec) && !/vehicle|rig|truck|equip|lcl/i.test(spec)) warn(`container size “${spec}” not understood, kept as text`);
    const officerText = text(r[C.officer]);
    const officers = officerText && officerText.toLowerCase() !== 'none' ? officerText.split(/[,/&]/).map((x) => title(x.trim())).filter(Boolean) : [];
    if (officers.length > 1) warn(`two officers (${officers.join(', ')}); ${officers[0]} is set as the officer`);
    const at = (d: string | null) => (d ? `${d}T00:00:00Z` : null);
    const status = text(r[C.status]);
    const boeText = text(r[C.boeStatus]);

    const file: RegisterRow['file'] = {
      service_type: /export/i.test(type) ? 'Export' : 'Import',
      mode: /road/i.test(type) ? 'Road' : /air/i.test(type) ? 'Air' : 'Sea',
      regime: /transship/i.test(type) ? 'Transshipment' : /transit/i.test(type) ? 'Transit' : null,
      register_no: id, register_status: status,
      register_remarks: [C.rem1, C.rem2, C.rem3, C.rem4, C.rem5].map((i) => text(r[i])).filter((x): x is string => !!x && !/^\d+(\.\d+)?$/.test(x)).join(' · ') || null,
      shipper: text(r[C.shipper]), cargo_description: text(r[C.commodity]),
      bl_or_awb_no: (() => { const b = text(r[C.bl]); return b && /\d/.test(b) ? tidy(b) : null; })(),
      container_spec: spec, teu, shipping_line_or_airline: lineName(text(r[C.line])), vessel_or_flight: text(r[C.vessel]),
      pre_alert_on: date(C.preAlert, 'pre-alert date'), opened_on: date(C.opsDate, 'operations date'),
      etd: date(C.etd, 'ETD', false), eta: date(C.eta, 'ETA', false), ata: date(C.ata, 'ATA'),
      permit_agencies: text(r[C.permitType]), permits_applied_on: date(C.permitApplied, 'permit applied date'), permits_approved_on: date(C.permitApproved, 'permit approved date'), permit_status: pick(text(r[C.permitStatus]), PERMIT),
      exemption_applied_on: date(C.exApplied, 'exemption applied date'), exemption_approved_on: date(C.exApproved, 'exemption approved date'), exemption_status: pick(text(r[C.exStatus]), PERMIT),
      declaration_no: text(r[C.boeNo]), boe_submitted_on: date(C.boeSub, 'BOE submission date'), boe_assessed_on: date(C.boeAss, 'BOE assessed date'), boe_status: pick(boeText, BOE),
      duty_paid_on: date(C.duty, 'duty payment date'), line_requested_on: date(C.lineReq, 'line request date'), line_paid_on: date(C.linePaid, 'line payment date'),
      trucks_requested_on: date(C.truckReq, 'truck request date'), trucks_received_on: date(C.truckRec, 'truck received date'), truck_delay_days: (() => { const d = num(r[C.truckDelay]); return d && d > 0 ? Math.round(d) : null; })(),
      cleared_on: date(C.cleared, 'clearance date'), invoiced_at: at(date(C.invoiced, 'invoiced date')), invoice_sent_on: date(C.invSent, 'invoice sent date'), closed_at: at(date(C.closed, 'file closed date')),
      currency: 'USD', quoted_amount: num(r[C.revenue]) || null, estimated_cost: num(r[C.cost]) || null,
    };
    if (file.cleared_on && file.ata && file.cleared_on < file.ata) warn('clearance date is before the arrival date');
    if (file.cleared_on && file.boe_submitted_on && file.cleared_on < file.boe_submitted_on) warn('clearance date is before the BOE was submitted');
    file.status = stageOf(file, status);
    // Dates later than the arrival date tell when the file was last worked on.
    file.last_activity_at = at([file.closed_at?.slice(0, 10), file.invoiced_at?.slice(0, 10), file.cleared_on, file.trucks_received_on, file.line_paid_on, file.duty_paid_on, file.boe_assessed_on, file.boe_submitted_on, file.permits_approved_on, file.permits_applied_on, file.opened_on, file.pre_alert_on].filter((x): x is string => !!x).sort().pop() ?? today)!;
    rows.push({ registerNo: id, customer, officer: officers[0] ?? null, file });
  }

  const rateCards = new Map<string, Json>();
  for (const [name, size, rev, exp] of (book.find((s) => s.name === 'Rate_Lookup')?.rows ?? []).slice(1)) {
    const c = customerName(text(name));
    if (!c) continue;
    const card = (rateCards.get(c) ?? { currency: 'USD', revenue: {}, expense: {} }) as { revenue: Record<string, number>; expense: Record<string, number> };
    const k = String(size ?? '').startsWith('20') ? 'per20' : 'per40';
    card.revenue[k] = num(rev) ?? 0;
    card.expense[k] = num(exp) ?? 0;
    rateCards.set(c, card as unknown as Json);
  }
  return { rows, rateCards, warnings };
}

/** Price list for a register name (as written in the workbook), also when one name is longer than the other. */
export function cardFor(name: string, cards: Map<string, Json>): Json | null {
  const key = [...cards.keys()].filter((k) => name === k || name.startsWith(`${k} `) || k.startsWith(`${name} `)).sort((a, b) => b.length - a.length)[0];
  return key ? cards.get(key)! : null;
}
