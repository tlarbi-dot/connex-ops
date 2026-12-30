import type { DocType, Extracted, Fields, ReadContainer } from './extract';

/** One paper after reading, still in the browser. */
export interface Paper { id: string; path: string; name: string; type: DocType; sure: boolean; fields: Fields; containers: ReadContainer[]; note?: string }

const NOISE = new Set(['LTD', 'LIMITED', 'CO', 'COMPANY', 'COMP', 'PLC', 'INC', 'LLC', 'GMBH', 'BV', 'SA', 'GH', 'GHANA', 'ENTERPRISE', 'ENTERPRISES', 'VENTURES', 'THE', 'AND', 'OF', 'MESSRS']);
export const nameWords = (s: string) => s.toUpperCase().replace(/[.'’]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter((w) => w && !NOISE.has(w));

/** 1 = same name, 0 = nothing in common. */
export function nameScore(a: string, b: string): number {
  const x = nameWords(a), y = nameWords(b);
  if (!x.length || !y.length) return 0;
  if (x.join('') === y.join('')) return 1;
  const both = x.filter((w) => y.includes(w)).length;
  const short = Math.min(x.length, y.length);
  if (both === short && x[0] === y[0]) return short === 1 && x[0]!.length < 4 ? 0.5 : 0.9;
  return both / new Set([...x, ...y]).size;
}

export interface CustomerName { id: string; name: string; aliases: string[] }
/** The customer who already has this name, or was learnt under it. "Ltd", "Ghana", dots and capitals make no difference. */
export const sameCustomer = <C extends { name: string; aliases: string[] }>(name: string, customers: C[]): C | undefined => {
  const plain = (s: string) => s.trim().replace(/\s+/g, ' ').toUpperCase();
  return customers.find((c) => [c.name, ...c.aliases].some((n) => plain(n) === plain(name) || nameScore(n, name) === 1));
};
/** Best customer for a name on a document; `sure` only when the name is the same or was learnt before. */
export function matchCustomer(name: string | undefined, customers: CustomerName[]): { id: string; sure: boolean } | null {
  if (!name) return null;
  let best: { id: string; score: number } | null = null, tie = false;
  for (const c of customers) {
    const score = Math.max(...[c.name, ...c.aliases].map((n) => nameScore(name, n)));
    if (!best || score > best.score) { best = { id: c.id, score }; tie = false; } else if (score === best.score) tie = true;
  }
  return best && best.score >= 0.6 && !tie ? { id: best.id, sure: best.score >= 0.9 } : null;
}

const key = (v?: string) => v?.toUpperCase().replace(/[^A-Z0-9]/g, '') || undefined;

/**
 * Sorts papers into shipments. Papers in one sub-folder belong together unless their BL numbers differ;
 * papers in different folders come together when they share a BL, declaration, container or file number.
 */
export function groupPapers(papers: Paper[]): Paper[][] {
  const parent = new Map(papers.map((p) => [p.id, p.id]));
  const root = (id: string): string => (parent.get(id) === id ? id : root(parent.get(id)!));
  const join = (a: string, b: string) => { const x = root(a), y = root(b); if (x !== y) parent.set(y, x); };
  const seen = new Map<string, string>();
  const tie = (k: string, id: string) => { const o = seen.get(k); if (o) join(o, id); else seen.set(k, id); };
  for (const p of papers) {
    const f = p.fields;
    if (key(f.bl_or_awb_no)) tie(`bl:${key(f.bl_or_awb_no)}`, p.id);
    if (f.declaration_no) tie(`boe:${f.declaration_no}`, p.id);
    if (f.file_ref) tie(`ref:${f.file_ref}`, p.id);
  }
  // A container links papers only where that does not put two different BLs together (containers are reused).
  const bls = (id: string) => new Set(papers.filter((p) => root(p.id) === root(id)).map((p) => key(p.fields.bl_or_awb_no)).filter(Boolean));
  const joinIfSafe = (a: string, b: string) => { if (new Set([...bls(a), ...bls(b)]).size <= 1) join(a, b); };
  const box = new Map<string, string>();
  for (const p of papers) for (const c of p.containers) { const o = box.get(c.no); if (o) joinIfSafe(o, p.id); else box.set(c.no, p.id); }
  // Papers without any number go with the rest of their folder, when that folder is about one shipment.
  const folders = new Map<string, Paper[]>();
  for (const p of papers) { const d = p.path.split('/').slice(0, -1).join('/'); folders.set(d, [...(folders.get(d) ?? []), p]); }
  for (const list of folders.values()) {
    const withBl = new Set(list.map((p) => key(p.fields.bl_or_awb_no)).filter(Boolean));
    if (withBl.size <= 1) list.slice(1).forEach((p) => joinIfSafe(list[0]!.id, p.id));
    else {
      const loose = list.filter((p) => !bls(p.id).size);
      loose.slice(1).forEach((p) => join(loose[0]!.id, p.id));
    }
  }
  const out = new Map<string, Paper[]>();
  for (const p of papers) out.set(root(p.id), [...(out.get(root(p.id)) ?? []), p]);
  return [...out.values()];
}

/** Which paper to believe first for each field. */
const TRUST: Partial<Record<keyof Fields, DocType[]>> = {
  bl_or_awb_no: ['Bill of Lading', 'AWB', 'Waybill', 'Delivery Order', 'Declaration'],
  consignee: ['Bill of Lading', 'AWB', 'Declaration', 'Commercial Invoice', 'Packing List', 'Waybill'],
  shipper: ['Bill of Lading', 'AWB', 'Commercial Invoice', 'Packing List', 'Waybill'],
  cargo_description: ['Bill of Lading', 'AWB', 'Commercial Invoice', 'Packing List', 'Declaration', 'Waybill'],
  hs_codes: ['Declaration', 'Bill of Lading', 'Commercial Invoice', 'Packing List'],
  packages: ['Bill of Lading', 'AWB', 'Packing List', 'Declaration'], weight_kg: ['Bill of Lading', 'AWB', 'Packing List', 'Declaration'],
  declaration_no: ['Declaration', 'Assessment', 'Release'], eta: ['Other', 'Delivery Order', 'Bill of Lading'], ata: ['Other', 'Delivery Order', 'Release', 'Declaration'],
};
const TRANSPORT: DocType[] = ['Bill of Lading', 'AWB', 'Waybill', 'Delivery Order', 'Other', 'Release', 'Declaration', 'Packing List', 'Commercial Invoice'];

export interface Found { value: string; from: string }
export interface GroupData { found: Record<string, Found>; containers: ReadContainer[]; service: 'Import' | 'Export' | 'Transport'; mode: 'Sea' | 'Air' | 'Road'; duty?: { amount: number; currency: string; paper: string } }

const GHANA = /\b(?:tema|takoradi|accra|kumasi|ghana|GHTEM|GHTKD|kotoka|elubo|aflao|paga)\b/i;

/** Puts the readings of one shipment's papers together; every value keeps the name of the paper it came from. */
export function combine(papers: Paper[]): GroupData {
  const found: Record<string, Found> = {};
  const pick = (k: keyof Fields) => {
    const order = TRUST[k] ?? TRANSPORT;
    const rank = (p: Paper) => { const i = order.indexOf(p.type); return i < 0 ? 99 : i; };
    const p = papers.filter((x) => x.fields[k] !== undefined).sort((a, b) => rank(a) - rank(b))[0];
    return p ? { v: p.fields[k]!, from: p.name } : undefined;
  };
  for (const k of ['bl_or_awb_no', 'shipper', 'consignee', 'notify', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage', 'port_of_loading', 'port_of_discharge', 'etd', 'eta', 'ata', 'cargo_description', 'packages', 'weight_kg', 'declaration_no', 'file_ref'] as const) {
    const x = pick(k);
    if (x) found[k] = { value: String(x.v), from: x.from };
  }
  const hs = pick('hs_codes');
  if (hs) found.hs_codes = { value: (hs.v as string[]).join(', '), from: hs.from };

  // A dated paper completes a step.
  const step = (type: DocType, field: string, ok = (_: Paper) => true) => {
    const p = papers.filter((x) => x.type === type && x.fields.date && ok(x)).sort((a, b) => a.fields.date!.localeCompare(b.fields.date!))[0];
    if (p) found[field] = { value: p.fields.date!, from: p.name };
  };
  step('Permit', 'permits_approved_on');
  step('Declaration', 'boe_submitted_on');
  step('Assessment', 'boe_assessed_on');
  step('Receipt', 'duty_paid_on', (p) => /dut(y|ies)|customs|tax/i.test(p.name) || !!p.fields.declaration_no);
  step('Release', 'cleared_on');
  step('POD', 'delivered_at');

  const containers = new Map<string, ReadContainer>();
  for (const p of papers) for (const c of p.containers) { const o = containers.get(c.no); containers.set(c.no, { no: c.no, size: o?.size ?? c.size, seal: o?.seal ?? c.seal }); }

  const from = found.port_of_loading?.value ?? '', to = found.port_of_discharge?.value ?? '';
  const has = (t: DocType) => papers.some((p) => p.type === t);
  const mode = has('AWB') || /^\d{3}-\d{8}$/.test(found.bl_or_awb_no?.value ?? '') ? 'Air' : has('Bill of Lading') || containers.size || found.vessel_or_flight ? 'Sea' : has('Waybill') ? 'Road' : 'Sea';
  const service = GHANA.test(from) && !GHANA.test(to) ? 'Export' : GHANA.test(from) && GHANA.test(to) && mode === 'Road' ? 'Transport' : 'Import';
  const a = papers.find((p) => p.type === 'Assessment' && p.fields.amount);
  return { found, containers: [...containers.values()], service, mode, duty: a && !found.duty_paid_on ? { amount: a.fields.amount!, currency: a.fields.amount_currency ?? 'GHS', paper: a.id } : undefined };
}

export type { Extracted };
