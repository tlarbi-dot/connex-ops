import type { Enums } from '../database.types';

export type DocType = Enums<'document_type'>;
/** A piece of text on a line with its left and right edge, so a value printed under its label can be found. */
export interface Seg { x0: number; x1: number; t: string }
export type Page = Seg[][];

export interface ReadContainer { no: string; size: string | null; seal: string | null }
export interface Fields {
  bl_or_awb_no?: string; shipper?: string; consignee?: string; notify?: string;
  shipping_line_or_airline?: string; vessel_or_flight?: string; voyage?: string;
  port_of_loading?: string; port_of_discharge?: string; etd?: string; eta?: string; ata?: string;
  cargo_description?: string; hs_codes?: string[]; packages?: number; weight_kg?: number;
  declaration_no?: string; file_ref?: string; date?: string; amount?: number; amount_currency?: string;
}
export interface Extracted { type: DocType; sure: boolean; fields: Fields; containers: ReadContainer[] }

// ── Text helpers ─────────────────────────────────────────────────────────
/** Plain text to lines; two or more spaces, a tab or a | start a new column. */
export function toPage(text: string): Page {
  return text.split(/\r?\n/).map((line) => {
    const segs: Seg[] = [];
    for (const m of line.matchAll(/[^\s|](?:[^\t|]*?[^\s|])??(?=\s{2,}|\t|\s*\||\s*$)/g)) segs.push({ x0: m.index * 6, x1: (m.index + m[0].length) * 6, t: m[0] });
    return segs;
  }).filter((l) => l.length);
}
const lineText = (l: Seg[]) => l.map((s) => s.t).join('  ');
const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s:;.,\-–#*]+|[\s:;,\-–*]+$/g, '').trim();

const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DATE = String.raw`\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}(?:st|nd|rd|th)?[-/. ]{0,2}(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-/., ]{0,2}\d{2,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?,? \d{4}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}`;
/** First date in a text. Numbers are read day first, as in Ghana, unless that is impossible. */
export function findDate(s: string): string | null {
  const m = new RegExp(`(?<![\\d.])(?:${DATE})(?!\\d)`, 'i').exec(s)?.[0].toLowerCase();
  if (!m) return null;
  let y: number, mo: number, d: number;
  const word = /[a-z]{3,}/.exec(m.replace(/(\d)(st|nd|rd|th)/, '$1'))?.[0].slice(0, 3);
  const nums = (m.match(/\d+/g) ?? []).map(Number);
  if (word) { mo = MON.indexOf(word) + 1; [d, y] = nums as [number, number]; }
  else if (nums[0]! > 999) [y, mo, d] = nums as [number, number, number];
  else { [d, mo, y] = nums as [number, number, number]; if (mo > 12 && d <= 12) [d, mo] = [mo, d]; }
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || y < 2015 || y > 2045) return null;
  return t.toISOString().slice(0, 10);
}

/** "12,500.50", "12.500,50" and "12500" to a number. */
export function toNumber(s: string): number | null {
  let v = s.replace(/[^\d.,]/g, '').replace(/[.,]+$/, '');
  if (/,\d{1,2}$/.test(v) || /\.\d{3},\d+$/.test(v)) v = v.replace(/\./g, '').replace(',', '.');
  else v = v.replace(/,/g, '');
  if ((v.match(/\./g) ?? []).length > 1) v = v.replace(/\./g, '');
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

// ── Numbers with a check digit ───────────────────────────────────────────
const LETTER = new Map<string, number>();
{ let v = 10; for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') { if (v % 11 === 0) v++; LETTER.set(c, v++); } }
/** ISO 6346: the last digit of a container number proves the rest was read correctly. */
export function validContainer(no: string): boolean {
  if (!/^[A-Z]{4}\d{7}$/.test(no)) return false;
  const sum = [...no.slice(0, 10)].reduce((a, c, i) => a + (LETTER.get(c) ?? Number(c)) * 2 ** i, 0);
  return (sum % 11) % 10 === Number(no[10]);
}
const OCR_DIGIT: Record<string, string> = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', B: '8', G: '6' };
export function validAwb(no: string): boolean {
  const d = no.replace(/\D/g, '');
  return d.length === 11 && Number(d.slice(3, 10)) % 7 === Number(d[10]);
}

const SIZE = /\b(?:(20|40|45)\s?(?:'|’|"|ft|feet)?\s?(HC|HQ|HIGH\s?CUBE|GP|DV|DC|DRY|RF|RH|REEFER|OT|FR|TK|STD)\b|(20|40|45)\s?(?:'|’|ft\b|feet\b)|([2L4])([025])([GRUPT])\d\b)/i;
function readSize(s: string): string | null {
  const m = SIZE.exec(s);
  if (!m) return null;
  if (m[4]) return (m[4] === '2' ? '20' : m[4] === 'L' ? '45' : '40') + (m[6]!.toUpperCase() === 'R' ? 'RF' : m[5] === '5' ? 'HC' : m[6]!.toUpperCase() === 'U' ? 'OT' : m[6]!.toUpperCase() === 'P' ? 'FR' : m[6]!.toUpperCase() === 'T' ? 'TK' : 'GP');
  const k = (m[2] ?? '').toUpperCase().replace(/\s/g, '');
  return (m[1] ?? m[3])! + (/HC|HQ|HIGH/.test(k) ? 'HC' : /^R/.test(k) ? 'RF' : ['OT', 'FR', 'TK'].includes(k) ? k : 'GP');
}

/** Container numbers with size and seal. Numbers that fail the check digit are corrected if one common misreading explains it, else left out. */
export function readContainers(pages: Page[]): ReadContainer[] {
  const out = new Map<string, ReadContainer>();
  for (const page of pages) {
    page.forEach((line, i) => {
      const text = lineText(line).toUpperCase();
      const hits = [...text.matchAll(/\b([A-Z]{3}[UJZ])[\s\-–]{0,2}([\dOQDILZSBG]{6})[\s\-–/]{0,2}([\dOQDILZSBG])(?![A-Z0-9])/g)];
      hits.forEach((m, n) => {
        const no = m[1] + [...(m[2]! + m[3]!)].map((c) => OCR_DIGIT[c] ?? c).join('');
        if (!validContainer(no)) return;
        // What belongs to this container: the rest of its line, and the next two lines up to another container.
        let near = text.slice(m.index + m[0].length, hits[n + 1]?.index);
        if (!hits[n + 1]) for (const l of page.slice(i + 1, i + 3)) { const t = lineText(l).toUpperCase(); if (/\b[A-Z]{3}[UJZ][\s-]?\d{6}/.test(t)) break; near += '\n' + t; }
        const before = n === 0 ? text.slice(0, m.index) : '';
        const seal = /SEALS?\s*(?:NO|NUMBER|NOS|#)?\.?\s*[:.#]?\s*([A-Z]{0,4}[\-\s]?\d{4,12})\b/.exec(near)?.[1]
          ?? /^[\s/|,;]+((?!\d{2}(?:HC|GP|DV|RF|HQ|OT))(?:[A-Z]{1,4}\d{5,10}|\d{6,10}))\b/.exec(near)?.[1];
        const old = out.get(no);
        out.set(no, { no, size: old?.size ?? readSize(near) ?? readSize(before), seal: old?.seal ?? (seal ? seal.replace(/[\s-]/g, '') : null) });
      });
    });
  }
  return [...out.values()];
}

// ── What kind of paper is it ─────────────────────────────────────────────
const KINDS: [DocType, RegExp, RegExp][] = [
  // type, words in the title or anywhere, words in the file name
  ['Other', /arrival\s+(?:notice|notification|advice)|booking\s+confirmation|statement\s+of\s+account/i, /arrival|booking|statement/i],
  ['Assessment', /assessment\s+(?:notice|report|result)|notice\s+of\s+assessment|tax\s+bill|duty\s+(?:payable|assessment)|total\s+(?:duty|tax(?:es)?)(?:\s+and\s+\w+)?\s+payable/i, /assess|tax.?bill/i],
  ['Declaration', /bill\s+of\s+entry|customs\s+declaration|single\s+administrative\s+document|goods\s+declaration|\bBOE\b\s*(?:no|number)|declaration\s+(?:no|number)|\bSAD\s?(?:500|form)/i, /\bboe\b|declaration|bill.?of.?entry|\bsad\b/i],
  ['AWB', /air\s?way\s?bill|\bHAWB\b|\bMAWB\b|airport\s+of\s+departure/i, /awb|air.?way/i],
  ['Delivery Order', /delivery\s+order/i, /delivery.?order|\bd\.?o\.?\b/i],
  ['POD', /proof\s+of\s+delivery|delivery\s+note|received\s+(?:the\s+above\s+)?(?:goods\s+)?in\s+good\s+(?:order|condition)/i, /\bpod\b|delivery.?note|proof.?of/i],
  ['Release', /release\s+(?:order|note|letter|message)|gate\s?(?:pass|out)|customs\s+release/i, /release|gate.?pass/i],
  ['Exemption', /exemption|tax\s+waiver|zero[\s-]rated/i, /exempt|waiver/i],
  ['Permit', /(?:import|export)\s+(?:permit|licen[cs]e)|import\s+declaration\s+form|\bIDF\b|permit\s+(?:no|number)|certificate\s+of\s+conformity|food\s+and\s+drugs\s+authority|ghana\s+standards\s+authority|phytosanitary|environmental\s+protection|clearance\s+permit/i, /permit|\bidf\b|\bfda\b|\bgsa\b|\bcoc\b|\bepa\b|phyto/i],
  ['Receipt', /official\s+receipt|payment\s+receipt|receipt\s+(?:no|number)|received\s+from/i, /receipt/i],
  ['Packing List', /packing\s+(?:list|slip)|weight\s+list/i, /pack|\bp\.?l\.?\b/i],
  ['Commercial Invoice', /commercial\s+invoice|(?:pro[\s-]?forma|tax|sales|export)?\s*invoice\s+(?:no|number|date)|\binvoice\b/i, /invoice|\binv\b|\bc\.?i\.?\b/i],
  ['Bill of Lading', /bills?\s+of\s+lading|sea\s?way\s?bill|combined\s+transport|port\s+of\s+loading[\s\S]{0,400}port\s+of\s+discharge|\bB\/L\s*(?:no|number)/i, /\bb\.?l\b|\bobl\b|\bhbl\b|\bmbl\b|lading/i],
  ['Waybill', /(?:road|truck|cargo)?\s*way\s?bill|consignment\s+note|\bCMR\b/i, /way.?bill|\bcmr\b/i],
];

export function classify(pages: Page[], name: string): { type: DocType; sure: boolean } {
  const lines = pages.flat().map(lineText);
  const title = lines.slice(0, 12).join('\n'), body = lines.join('\n');
  const base = name.split('/').pop()!.replace(/\.[^.]+$/, '').replace(/[_\-.]+/g, ' ');
  let best: { type: DocType; score: number } = { type: 'Other', score: 0 }, second = 0;
  for (const [type, words, file] of KINDS) {
    const inTitle = words.exec(title);
    // A title stands on its own line; the same words inside a sentence count for less.
    const alone = lines.slice(0, 12).some((l) => { const m = words.exec(l); return !!m && l.length < m[0].length + 34; });
    const score = (alone ? 5 : inTitle ? 3 : words.test(body) ? 1.5 : 0) + (file.test(base) ? 3 : 0);
    if (score > best.score) { second = best.score; best = { type, score }; } else second = Math.max(second, score);
  }
  return { type: best.type, sure: best.score >= 3 && best.score - second >= 1 };
}

// ── Values next to or under a label ──────────────────────────────────────
const LABEL = /\b(shipper|exporter|consignor|consignee|notify|vessel|voyage|voy|port|place|b\/?l|bill of lading|waybill|booking|container|seal|marks|description|gross|net|weight|measurement|freight|date|invoice|declaration|eta|etd|ata|arrival|departure|packages|hs code|carrier|agent|buyer|seller|terms|currency|total|tel|telephone|email|phone|reference|page|country|airport|flight|quantity|unit|amount|tin|regime)\b/i;
const looksLabel = (t: string) => t.length < 60 && (/:\s*$/.test(t) || (LABEL.test(t) && !/\d{4,}/.test(t) && !/\b(ltd|limited|llc|inc|gmbh|b\.?v|s\.?a|co|company|plc|enterprise)\b\.?/i.test(t)));

interface Hit { value: string; page: number; line: number; seg: Seg; inline: boolean }
/** All values found for a label: after it, in the next column, or printed underneath. */
function* values(pages: Page[], label: RegExp): Generator<Hit> {
  for (let p = 0; p < pages.length; p++) for (let i = 0; i < pages[p]!.length; i++) {
    const line = pages[p]![i]!;
    for (let s = 0; s < line.length; s++) {
      const m = label.exec(line[s]!.t);
      if (!m) continue;
      const seg = line[s]!;
      const rest = clean(seg.t.slice(m.index + m[0].length).replace(/^(?:['’`]?s\b)?\s*(?:\([^)]*\)?|no\.?|number|(?:full\s+|complete\s+)?names?(?:\s*(?:and|&|\/)\s*address)?|and\s+address)?\s*[:.#]*/i, ''));
      if (rest && (!looksLabel(rest) || /^\d/.test(rest))) yield { value: rest, page: p, line: i, seg, inline: true };
      const next = line[s + 1];
      const under: Hit[] = [];
      for (let k = i + 1; k <= i + 2 && k < pages[p]!.length && !under.length; k++)
        for (const v of pages[p]![k]!) if (v.x0 < seg.x1 + 4 && v.x1 > seg.x0 - 4 && v.x0 > seg.x0 - 30 && !looksLabel(v.t)) { under.push({ value: clean(v.t), page: p, line: k, seg: v, inline: false }); break; }
      const right: Hit[] = !rest && next && !looksLabel(next.t) && next.x0 - seg.x1 < 260 ? [{ value: clean(next.t), page: p, line: i, seg: next, inline: true }] : [];
      // "Label:   value" reads right first; a boxed form reads downwards first.
      yield* /:\s*$/.test(seg.t) ? [...right, ...under] : [...under, ...right];
    }
  }
}
function first<T>(pages: Page[], label: RegExp, read: (v: string) => T | null | undefined): T | undefined {
  for (const h of values(pages, label)) { const v = read(h.value); if (v !== null && v !== undefined && v !== '') return v; }
  return undefined;
}

const NAME = (v: string) => {
  const s = clean(v.replace(/\b(?:tel|phone|email|tin|p\.?\s?o\.?\s?box)\b.*$/i, '').replace(/\(?complete name.*$/i, ''));
  return s.length >= 3 && s.length <= 90 && /[A-Za-z]{3}/.test(s) && !/^(?:to (?:the )?order|same as|as per|not negotiable|if consigned|name and address|copy|original|details)/i.test(s) ? s : null;
};
const PORT = (v: string) => {
  const s = clean(v.replace(/\b\d{4,}.*$/, '').replace(/\((?:[^)]*)\)/g, ' '));
  return s.length >= 3 && s.length <= 45 && /^[A-Za-zÀ-ÿ' .,/&-]+$/.test(s) && !LABEL.test(s) ? s.replace(/\b[A-Z]{2,}\b/g, (w) => (w.length > 3 ? w[0] + w.slice(1).toLowerCase() : w)) : null;
};

const LINES: [RegExp, string][] = [
  [/maersk|sealand|safmarine/i, 'MAERSK'], [/mediterranean shipping|\bMSC\b/i, 'MSC'], [/cma[\s-]?cgm|delmas/i, 'CMA CGM'], [/hapag/i, 'HAPAG-LLOYD'],
  [/ocean network express|\bONE\s+(?:line|ghana)/i, 'ONE'], [/cosco/i, 'COSCO'], [/evergreen/i, 'EVERGREEN'], [/\bOOCL\b|orient overseas/i, 'OOCL'], [/pacific international|\bPIL\b/i, 'PIL'],
  [/grimaldi/i, 'GRIMALDI'], [/\bZIM\b/i, 'ZIM'], [/yang ming/i, 'YANG MING'], [/\barkas\b/i, 'ARKAS'], [/\bCMB\b/, 'CMB'],
];
const AIRLINES: Record<string, string> = { '020': 'Lufthansa Cargo', '057': 'Air France', '074': 'KLM', '125': 'British Airways', '157': 'Qatar Airways', '176': 'Emirates', '235': 'Turkish Airlines', '071': 'Ethiopian Airlines', '706': 'Kenya Airways', '083': 'South African Airways', '082': 'Brussels Airlines', '932': 'Virgin Atlantic', '006': 'Delta', '016': 'United' };
/** Which line a BL number belongs to, by its shape. */
function lineOfBl(bl: string): string | null {
  if (/^(MEDU|MSCU)/.test(bl)) return 'MSC';
  if (/^(MAEU)?\d{9}$/.test(bl)) return 'MAERSK';
  if (/^HLCU/.test(bl)) return 'HAPAG-LLOYD';
  if (/^ONEY/.test(bl)) return 'ONE';
  if (/^COSU/.test(bl)) return 'COSCO';
  if (/^OOLU/.test(bl)) return 'OOCL';
  if (/^EGLV/.test(bl)) return 'EVERGREEN';
  if (/^S\d{9}$/.test(bl)) return 'GRIMALDI';
  return null;
}
const BL_SHAPES = /\b(MEDU[A-Z0-9]{6,10}|HLCU[A-Z0-9]{8,13}|ONEY[A-Z]{3,4}[A-Z0-9]{8}|COSU\d{10}|OOLU\d{10}|EGLV\d{12}|MAEU\d{9}|ZIMU[A-Z]{3}\d{6,9}|PABV\d{8,10})\b/g;

function readBl(pages: Page[], text: string, type: DocType): string | undefined {
  const upper = text.toUpperCase();
  const awb = () => { for (const m of upper.matchAll(/\b(\d{3})[\s-]{0,3}(\d{4})[\s-]?(\d{4})\b/g)) if (validAwb(m[0])) return `${m[1]}-${m[2]}${m[3]}`; return undefined; };
  if (type === 'AWB') { const a = awb(); if (a) return a; }
  const good = (v: string) => {
    const s = v.toUpperCase().replace(/^(?:NO|NUMBER)\b[.:\s]*/, '').split(/\s{2,}|[,;(]|\s(?=[A-Z]{4,}\s)|\s+(?:DATE|PAGE|BOOKING|VESSEL)\b/)[0]!.trim();
    const t = (/^[A-Z0-9][A-Z0-9/-]{5,19}(?=\s|$)/.exec(s)?.[0] ?? '').replace(/[-/]$/, '');
    return /\d{4,}|\d.*\d.*\d.*\d/.test(t) && !validContainer(t) && !findDate(t) ? t : null;
  };
  const label = /(?:\b(?:master |house |ocean |original )?(?:b\s?\/\s?l|bl|mbl|hbl|bill\s+of\s+lading|sea\s?way\s?bill|waybill|b\/l\s*\/?\s*awb|transport\s+document|manifest\s+bl)\b)\s*(?:-|\/)?\s*(?:no|number|nr|ref|#)\b\.?/i;
  const strong = [...upper.matchAll(BL_SHAPES)].map((m) => m[1]!).filter((x) => !validContainer(x) && !/^[A-Z]{4}\d{7}$/.test(x));
  const byLabel = first(pages, label, good);
  if (byLabel && (strong.length === 0 || strong.includes(byLabel))) return byLabel.replace(/^MAEU(?=\d{9}$)/, '');
  if (strong[0]) return strong[0].replace(/^MAEU(?=\d{9}$)/, '');
  if (byLabel) return byLabel;
  const inline = /\b(?:B\s?\/\s?L|BL|BILL OF LADING)\s*(?:NO|NUMBER)?\.?\s*[:#]\s*([A-Z0-9-]{6,20})\b/.exec(upper)?.[1];
  if (inline && good(inline)) return good(inline)!;
  return type === 'Other' ? undefined : awb();
}

const COUNT_WORD = 'packages?|pkgs?|cartons?|ctns?|bags?|pallets?|plts?|drums?|cases?|crates?|bales?|rolls?|boxes|bundles?|pieces|pcs|ibcs?';

/** Reads one document. `name` is the path of the file, used as a hint only. */
export function extract(pages: Page[], name: string): Extracted {
  const { type, sure } = classify(pages, name);
  const text = pages.flat().map(lineText).join('\n');
  const f: Fields = {};
  const containers = readContainers(pages);
  const transport = ['Bill of Lading', 'AWB', 'Waybill', 'Delivery Order', 'Release', 'Other'].includes(type);

  f.file_ref = /\bCNX-(?:IMP|EXP|TRN|WHS)-\d{4}-\d{4,}\b/i.exec(`${name}\n${text}`)?.[0].toUpperCase();
  f.bl_or_awb_no = readBl(pages, text, type) ?? [...name.toUpperCase().matchAll(BL_SHAPES)].map((m) => m[1]!).find((x) => !/^[A-Z]{4}\d{7}$/.test(x));

  f.shipper = first(pages, /\b(?:shipper|consignor|exporter|seller|supplier)\b(?:\s*\/\s*exporter)?(?:'s)?/i, NAME);
  f.consignee = first(pages, /(?<!\bas\s+)\b(?:consignee|importer|buyer|bill(?:ed)?\s+to|sold\s+to|declarant's\s+client)\b/i, NAME);
  f.notify = first(pages, /\bnotify(?:\s+party)?(?:\s+address)?\b/i, NAME);

  // The line's own name is at the top or in the "carrier" box, so the first one named wins over names in small print.
  const byBl = f.bl_or_awb_no && type !== 'AWB' ? lineOfBl(f.bl_or_awb_no) : null;
  const head = pages[0]?.slice(0, 14).map(lineText).join('\n') ?? '';
  f.shipping_line_or_airline = byBl && !/^\d{9}$/.test(f.bl_or_awb_no!) ? byBl
    : type === 'AWB' || (f.bl_or_awb_no && validAwb(f.bl_or_awb_no)) ? AIRLINES[f.bl_or_awb_no?.slice(0, 3) ?? '']
    : LINES.map(([re, n]) => ({ n, at: head.search(re) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at)[0]?.n
      ?? (transport ? LINES.map(([re, n]) => ({ n, at: text.search(re) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at)[0]?.n ?? byBl ?? undefined : undefined);

  const vv = first(pages, /\b(?:ocean\s+|exporting\s+|carrying\s+|mother\s+)?vessel(?:'s)?(?:\s+name)?(?:\s*(?:\/|and|&|,)\s*(?:voyage|voy)\.?(?:\s*(?:no|number)\.?)?)?/i, (v) => {
    const s = clean(v.replace(/^\s*(?:and|\/)?\s*(?:voyage|voy)\.?\s*(?:no|number)?\.?[:\s]*/i, '').replace(/^(?:MV|M\/V)\s+/i, ''));
    return /[A-Za-z]{3}/.test(s) && s.length <= 60 && !/^(?:name|no|agent|and)\b/i.test(s) && !findDate(s) ? s : null;
  });
  if (vv) {
    const m = /^(.*?[A-Za-z]{2,}.*?)(?:\s*\/\s*|\s+(?:voy(?:age)?\.?\s*(?:no\.?)?\s*:?\s*)|\s+-\s+|\s{1,})((?=[A-Z0-9-]*\d)[A-Z0-9-]{3,10})$/i.exec(vv);
    f.vessel_or_flight = clean(m ? m[1]! : vv).toUpperCase();
    if (m) f.voyage = m[2]!.toUpperCase();
  }
  f.voyage ??= first(pages, /\b(?:voyage|voy)\b\.?\s*(?:no|number)?\b/i, (v) => /^(?=[A-Z0-9/-]*\d)[A-Z0-9/-]{2,10}(?=\s|$)/i.exec(v)?.[0].toUpperCase());
  if (type === 'AWB') f.vessel_or_flight ??= first(pages, /\bflight\b(?:\s*(?:no|number))?/i, (v) => /\b[A-Z0-9]{2}\s?\d{3,4}\b/i.exec(v)?.[0].toUpperCase());

  f.port_of_loading = first(pages, /\b(?:port|airport|place)\s+of\s+(?:loading|departure)\b|\bPOL\b/i, PORT);
  f.port_of_discharge = first(pages, /\b(?:port|airport|place)\s+of\s+(?:discharge|destination|unloading)\b|\bPOD\b(?=\s*[:.]|$)/i, PORT);

  const near = (label: RegExp) => first(pages, label, findDate);
  f.eta = near(/\bE\.?T\.?A\b\.?|\b(?:estimated|expected)\s+(?:time\s+|date\s+)?(?:of\s+)?arrival(?:\s+date)?\b/i);
  f.etd = near(/\bE\.?T\.?D\b\.?|\bshipped\s+on\s+board(?:\s+date)?\b|\b(?:on\s+board|sailing)\s+date\b|\b(?:estimated\s+)?(?:date\s+of\s+)?departure\s+date\b|\bladen\s+on\s+board\b/i);
  f.ata = near(/\bA\.?T\.?A\b\.?|\b(?:actual|vessel)\s+arriv(?:al|ed)(?:\s+date)?\b|\b(?:arrived|discharged)\s+on\b|\bdate\s+of\s+arrival\b/i);

  // Declaration number: 11 digits, the 4th and 5th are the year. Trust it anywhere next to its label.
  const boe = (v: string) => /(?<!\d)\d{3}(?:2\d)\d{6}(?!\d)/.exec(v.replace(/(?<=\d)\s(?=\d)/g, ''))?.[0];
  f.declaration_no = first(pages, /\b(?:declaration|BOE|bill\s+of\s+entry|SAD|customs\s+(?:ref|reference|entry)|entry)\b\s*(?:no|number|ref|reference|#)?\b\.?/i, boe)
    ?? (type === 'Declaration' || type === 'Assessment' || type === 'Release' ? boe(text) : undefined);

  if (['Bill of Lading', 'AWB', 'Commercial Invoice', 'Packing List', 'Declaration', 'Waybill', 'Delivery Order', 'Permit'].includes(type)) {
    f.cargo_description = readCargo(pages);
    const hs = new Set<string>();
    for (const m of text.matchAll(/\b(?:H\.?S\.?|harmoni[sz]ed|commodity|tariff)\s*(?:system\s*)?(?:codes?|heading|no|number)?\.?\s*[:#]?\s*((?:\d{4}[. ]?\d{2}(?:[. ]?\d{2}){0,2}[\s,;/&]*)+)/gi))
      for (const c of m[1]!.matchAll(/\d{4}[. ]?\d{2}(?:[. ]?\d{2}){0,2}/g)) hs.add(c[0].replace(/[. ]/g, ''));
    if (type === 'Declaration' || type === 'Commercial Invoice' || type === 'Packing List') for (const m of text.matchAll(/(?<![\d.,])(\d{4}\.\d{2}(?:\.\d{2}){0,2})(?![\d.,])/g)) if (/^(0[1-9]|[1-8]\d|9[0-7])/.test(m[1]!)) hs.add(m[1]!.replace(/\./g, ''));
    if (hs.size) f.hs_codes = [...hs].slice(0, 12);

    const count = (s: string) => { const m = new RegExp(`(?<![\\d.,])(\\d{1,3}(?:,\\d{3})+|\\d{1,6})\\s*(?:x\\s*)?(?:${COUNT_WORD})\\b`, 'i').exec(s); return m ? toNumber(m[1]!) : null; };
    f.packages = first(pages, /\btotal\b(?:\s+(?:no|number)\.?\s+of)?(?:\s+(?:packages|pkgs|cartons|containers received by the carrier))?/i, count)
      ?? first(pages, /\b(?:no|number|total)\.?\s+(?:of\s+)?(?:packages|pkgs|pieces|cartons)\b(?:\s*(?:rcp|and\s+kind))?/i, (v) => count(v) ?? (/^\d[\d,]*$/.test(v) ? toNumber(v) : null)) ?? count(text) ?? undefined;
    f.weight_kg = readWeight(pages, text);
  }

  if (type !== 'Other') f.date = near(/\b(?:date\s+of\s+(?:issue|assessment|payment|submission|registration|delivery|release|approval)|(?:issue|issued|assessment|payment|submission|registration|delivery|release|approval|receipt|declaration)\s+(?:date|on)|dated?)\b/i) ?? undefined;
  if (type === 'Assessment' || type === 'Receipt') {
    const money = (v: string) => { const m = /(?:GHS|GH[¢₵C]|USD|\$|EUR|€)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+\.\d{2}|\d{3,})/i.exec(v); const n = m ? toNumber(m[1]!) : null; return n && n > 0 ? n : null; };
    f.amount = first(pages, /\b(?:grand\s+)?total\s+(?:amount\s+|duty\s+|tax(?:es)?\s+|duties\s+)?(?:and\s+\w+\s+)?(?:payable|due|assessed|paid)\b|\b(?:total\s+)?amount\s+(?:payable|due|assessed|paid)\b|\bgrand\s+total\b/i, money) ?? first(pages, /\btotal\b/i, money);
    if (f.amount) f.amount_currency = /\bUSD\b|\$/.test(text) && !/GHS|GH[¢₵]/.test(text) ? 'USD' : 'GHS';
  }
  for (const k of Object.keys(f) as (keyof Fields)[]) if (f[k] === undefined || f[k] === null) delete f[k];
  return { type, sure, fields: f, containers };
}

function readWeight(pages: Page[], text: string): number | undefined {
  const kg = (v: string) => { const m = /(\d[\d,. ]*\d|\d)\s*(kgs?|kilos?|kilograms?|mt|tons?|tonnes?)?\b/i.exec(v); const n = m ? toNumber(m[1]!.replace(/ /g, '')) : null; return n && n > 1 ? (/^(mt|ton)/i.test(m![2] ?? '') ? n * 1000 : n) : null; };
  const total = first(pages, /\btotal\s+(?:gross\s+)?(?:weight|wt)\b(?:\s*\(?kgs?\)?)?|\bgross\s+weight\s+total\b/i, kg);
  if (total) return total;
  const all = [...text.matchAll(/(\d{1,3}(?:[, ]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(?:kgs?|kilograms?)\b/gi)].map((m) => toNumber(m[1]!.replace(/ /g, ''))).filter((n): n is number => !!n && n > 1);
  return all.length ? Math.max(...all) : first(pages, /\bgross\s+(?:weight|wt)\b(?:\s*\(?kgs?\)?)?/i, kg);
}

const NOT_CARGO = /^(?:(?:said|shipper|particulars|freight|total|page|marks|as per|container|seal|gross|net|hs code|kind of|no\.? of|unit|qty|quantity|amount|price|item)\b.*|[\d\s.,x/'"-]+)$/i;
function readCargo(pages: Page[]): string | undefined {
  for (const page of pages) for (let i = 0; i < page.length; i++) {
    const head = page[i]!.find((s) => /\b(?:description|nature\s+and\s+quantity)\s*(?:of\s+(?:the\s+)?(?:goods|packages|cargo|commodit\w+|contents))?|\bcommodity\b(?!\s*code)|\bgoods\s+description\b/i.test(s.t));
    if (!head) continue;
    const same = clean(head.t.replace(/^.*?(?:description(?:\s+of\s+(?:packages\s+and\s+|the\s+)?\w+)?|nature\s+and\s+quantity(?:\s+of\s+goods)?|commodity)\s*[:]/i, ''));
    if (/:/.test(head.t) && same.length > 3 && same !== clean(head.t)) return same.replace(/[,;]?\s*\bh\.?s\.?\s*code.*$/i, '').slice(0, 160);
    const got: string[] = [];
    for (const line of page.slice(i + 1, i + 9)) {
      // The table ends at the totals; what follows is freight and small print.
      if (/^\W*(?:grand\s+|sub\s?)?total\b|\bfreight\s+(?:pre\s?paid|collect|payable)|terms\s+and\s+conditions|shipped\s+on\s+board|\bmerchant\b/i.test(lineText(line))) break;
      for (const s of line) {
        if (s.x1 < head.x0 - 10 || s.x0 > head.x1 + 160) continue;
        let t = clean(s.t.replace(new RegExp(`^\\s*(?:\\d[\\d,]*\\s*(?:x\\s*)?(?:${COUNT_WORD})\\b\\s*(?:of\\b)?)`, 'i'), '').replace(/^\d+\s*x\s*\d{2}['’\w\s]*(?:container|cont|hc|gp|dv)\w*\s*(?:s\.?t\.?c\.?|said to contain)?[:\s]*/i, '').replace(/\bs\.?t\.?c\.?:?/i, ''));
        t = t.replace(/\bh\.?s\.?\s*code.*$/i, '').trim();
        if (t.length < 4 || !/[A-Za-z]{3}/.test(t) || NOT_CARGO.test(t) || /\b[A-Z]{4}\s?\d{7}\b/.test(t)) continue;
        if (!got.includes(t)) got.push(t);
        break;
      }
      if (got.length >= 2) break;
    }
    if (got.length) return got.join(', ').slice(0, 160);
  }
  return undefined;
}
