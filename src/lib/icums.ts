import { toIsoDate } from './format';
import { groupOf } from './regime';

/**
 * Reads the text somebody copied from the Cargo Tracking page of ICUMS.
 * The app never visits ICUMS itself: that site refuses requests that do not come from its own pages.
 */
export const ICUMS_URL = 'https://external.unipassghana.com/';

/** The boxes of a file ICUMS can fill in, in the order they are shown. */
export const ICUMS_BOXES = [
  ['bl_or_awb_no', 'BL / AWB number', 'text'], ['vessel_or_flight', 'Vessel / flight', 'text'], ['voyage', 'Voyage', 'text'],
  ['port_of_loading', 'Port of loading', 'text'], ['port_of_discharge', 'Port of discharge', 'text'],
  ['eta', 'ETA', 'date'], ['ata', 'ATA (actual arrival)', 'date'], ['packages', 'Packages', 'number'], ['weight_kg', 'Weight (kg)', 'number'],
  ['declaration_no', 'Declaration / BOE no.', 'text'], ['boe_submitted_on', 'BOE submitted', 'date'], ['boe_assessed_on', 'BOE assessed', 'date'],
  ['do_no', 'DO number', 'text'], ['do_valid_until', 'DO valid until', 'date'],
  ['ucl_on', 'On the UCL since', 'date'], ['ucl_cleared_on', 'Cleared from the UCL', 'date'],
  ['cleared_on', 'Customs cleared', 'date'], ['delivered_at', 'Delivered', 'date'],
] as const;
export type IcumsBox = (typeof ICUMS_BOXES)[number][0];
/** The day the cargo went through the gate is the day it was cleared and delivered, so ICUMS wins over what the file says. */
export const GATE_BOXES: readonly IcumsBox[] = ['cleared_on', 'delivered_at'];
export type Gate = 'in' | 'out';
/** An export is done when it goes into the port, every other file when it comes out. */
export const gateOf = (s: Parameters<typeof groupOf>[0]): Gate => (groupOf(s) === 'export' ? 'in' : 'out');
export const boxLabel = (k: IcumsBox, gate: Gate) => ICUMS_BOXES.find((b) => b[0] === k)![1] + (GATE_BOXES.includes(k) ? ` (gate ${gate})` : '');
export interface IcumsContainer { no: string; size: string; seal: string }
export interface Icums { bl: string; status: string; demurrage: string | null; boxes: Partial<Record<IcumsBox, string>>; containers: IcumsContainer[]; listed: number }

/** Every label of the result, so an empty answer never takes the next label as its value. */
const LABELS = new Set(['Cargo Reference No.', 'BL(AWB) No.', 'Current Status', 'Vessel Name(Flight) / Voyage No.', 'Estimated Date of Arrival', 'Customs Office', 'Nationality of Vessel (Aircraft)',
  'Carrier', 'Shipping Agent', 'Cargo Type', 'BL(AWB)Type / Rotation No.', 'Forwarder', 'Port of Loading', 'Port of Discharge', 'Packing Type', 'Package', 'Gross Weight', 'Net Weight',
  'Description of Goods', 'Terminal', 'Last Location', 'D/O No.', 'Place of Delivery / Final Destination', 'Manifest Submission Date', 'Manifest Approval Date', 'Discharge Declaration Submission Date',
  'Discharge Declaration Confirmation Date', 'Discharge Declaration Approval Date', 'Actual Date of Arrival', 'List', 'Tracking List']);
const day = (v?: string | null) => toIsoDate(/\d{2}\/\d{2}\/\d{4}/.exec(v ?? '')?.[0]);
const amount = (v: string) => { const m = /^[\d,]+(?:\.\d+)?/.exec(v)?.[0].replace(/,/g, ''); return m && Number(m) > 0 ? String(Number(m)) : ''; };
/** 45G1 is how ICUMS writes 40HC. A size this list does not know is kept as it is. */
const sizeName = (iso: string) => {
  const m = /^([24L])([0-9])([GRUPT])\d$/.exec(iso);
  if (!m) return iso;
  const high = m[2] === '5' || m[2] === '6';
  return ({ 2: '20', 4: '40', L: '45' } as Record<string, string>)[m[1]!]! + ({ G: high ? 'HC' : 'GP', R: 'RF', U: 'OT', P: 'FR', T: 'TK' } as Record<string, string>)[m[3]!]!;
};
export const plain = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Some files write the letters of the shipping line before the BL number, ICUMS often does not. */
export function sameBl(a: string, b: string) {
  const [x, y] = [plain(a), plain(b)].sort((p, q) => p.length - q.length) as [string, string];
  return x === y || (x.length >= 7 && y.endsWith(x) && /^[A-Z]{4}$/.test(y.slice(0, -x.length)));
}

export function readIcums(pasted: string, gate: Gate = 'out'): Icums | null {
  const lines = pasted.replace(/\u00a0/g, ' ').split(/\r?\n/).map((l) => l.trim());
  const start = lines.lastIndexOf('BL(AWB) No.');
  if (start < 0) return null;
  const at = (label: string) => {
    const i = lines.indexOf(label, start), out: string[] = [];
    if (i < 0) return '';
    for (let j = i + 1; j < lines.length && !LABELS.has(lines[j]!); j++) if (lines[j]) out.push(lines[j]!);
    return out.join(' ');
  };
  const bl = at('BL(AWB) No.');
  if (!/^[A-Z0-9][A-Z0-9 /-]{4,34}$/i.test(bl)) return null;
  const port = (v: string) => v.replace(/^\[[^\]]*\]\s*/, '');

  // The history: two lines for each event, the newest first.
  const events: { what: string; on: string; no: string }[] = [];
  for (let i = start; i < lines.length - 1; i++) {
    const a = lines[i]!.split('\t').map((c) => c.trim()), b = lines[i + 1]!.split('\t').map((c) => c.trim()), on = day(b[0]);
    if (/^\d{1,3}$/.test(a[0]!) && a[1] && on) events.push({ what: a[1].toLowerCase(), on, no: b.slice(1).filter((c) => /^\d{8,14}$/.test(c)).at(-1) ?? '' });
  }
  const find = (re: RegExp, no?: string) => events.filter((e) => re.test(e.what) && (!no || e.no === no));
  const boe = find(/^boe declaration/).find((e) => e.no)?.no ?? '';
  // The newest declaration counts. It was submitted the first time it shows, and assessed the last time.
  const submitted = boe ? find(/^boe declaration submitted/, boe).at(-1)?.on : undefined, assessed = boe ? find(/^boe declaration assess?ment/, boe)[0]?.on : undefined;
  const listed = events.findIndex((e) => /registered with ucl/.test(e.what)), cleared = events.findIndex((e) => /^cleared ucl/.test(e.what));

  // "Gate Out" or "Gate Out Confirm End" (for an export the same with "In"). The newest one counts. One that is only submitted does not.
  const passed = events.findIndex((e) => /^gate[ -]?(in|out)( confirm(ed)?( end(ed)?)?)?$/.exec(e.what)?.[1] === gate), back = events.findIndex((e) => /^gate[ -]?in\b/.test(e.what));
  // An import that went back in after it came out has not left. An export may well go out of a warehouse before or after.
  const through = passed >= 0 && (gate === 'in' || back < 0 || passed < back) ? events[passed]!.on : null;

  const ship = at('Vessel Name(Flight) / Voyage No.'), cut = ship.lastIndexOf(' / '), order = at('D/O No.');
  const found: Record<IcumsBox, string | null | undefined> = {
    bl_or_awb_no: bl, vessel_or_flight: cut < 0 ? ship : ship.slice(0, cut).trim(), voyage: cut < 0 ? '' : ship.slice(cut + 3).trim(),
    port_of_loading: port(at('Port of Loading')), port_of_discharge: port(at('Port of Discharge')),
    eta: day(at('Estimated Date of Arrival')), ata: day(at('Actual Date of Arrival')), packages: amount(at('Package')), weight_kg: amount(at('Gross Weight')),
    declaration_no: boe, boe_submitted_on: submitted, boe_assessed_on: assessed,
    do_no: /\bDO\d{6,}\b/.exec(order)?.[0], do_valid_until: day(/[\d/]{10}\s*\[Validity\]/i.exec(order)?.[0]),
    ucl_on: events[listed]?.on,
    // On the list again after it was cleared: it is not cleared now.
    ucl_cleared_on: cleared >= 0 && (listed < 0 || cleared < listed) ? events[cleared]!.on : null,
    cleared_on: through, delivered_at: through,
  };
  const containers = lines.slice(start).flatMap((l) => {
    const c = l.split('\t').map((x) => x.trim());
    return /^[A-Z]{4}\d{7}$/.test(c[0]!) && c.length > 3 ? [{ no: c[0]!, size: sizeName(c[1]!), seal: c[3]! }] : [];
  });
  return {
    bl, status: at('Current Status'), demurrage: day(/[\d/]{10}\s*\[Demurrage\]/i.exec(order)?.[0]),
    boxes: Object.fromEntries(Object.entries(found).filter(([, v]) => v)) as Icums['boxes'],
    containers: containers.filter((c, i) => containers.findIndex((o) => o.no === c.no) === i),
    listed: Number(/Container List \((\d+)\)/.exec(pasted)?.[1] ?? 0),
  };
}

/** A second copy, with the other list of the page open, adds what the first one did not have. */
export const joinIcums = (a: Icums | null, b: Icums): Icums => !a || plain(a.bl) !== plain(b.bl) ? b
  : { ...a, ...b, demurrage: b.demurrage ?? a.demurrage, boxes: { ...a.boxes, ...b.boxes }, containers: b.containers.length ? b.containers : a.containers };

/** Does the file already say the same? */
export const sameValue = (box: IcumsBox, mine: string, theirs: string) =>
  box === 'bl_or_awb_no' ? sameBl(mine, theirs) : box === 'packages' || box === 'weight_kg' ? Number(mine) === Number(theirs) : plain(mine) === plain(theirs);
