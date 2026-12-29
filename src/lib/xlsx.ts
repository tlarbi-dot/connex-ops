import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

/** Small .xlsx reader and writer: values only, no macros, no formulas. Works on the server and in the browser. */
export type Cell = string | number | boolean | null;
export interface Sheet { name: string; rows: Cell[][] }

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unescapeXml = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITY[e] ?? m);
const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1]!)).join('');
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

export function readXlsx(bytes: Uint8Array, only?: string): Sheet[] {
  const zip = unzipSync(bytes, { filter: (f) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(f.name) && f.originalSize < 200e6 });
  const file = (name: string) => (zip[name] ? strFromU8(zip[name]!) : '');
  const shared = [...file('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]!.replace(/<rPh[\s\S]*?<\/rPh>/g, '')));
  const rels = new Map([...file('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target')?.replace(/^\/?(xl\/)?/, '')]));
  return [...file('xl/workbook.xml').matchAll(/<sheet\s[^>]*>/g)]
    .map((m) => ({ name: unescapeXml(attr(m[0], 'name') ?? ''), path: `xl/${rels.get(attr(m[0], 'r:id'))}` }))
    .filter((s) => !only || s.name === only)
    .map(({ name, path }) => ({ name, rows: readRows(file(path), shared) }));
}

function readRows(xml: string, shared: string[]): Cell[][] {
  const rows: Cell[][] = [];
  for (const r of xml.matchAll(/<row\s([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row: Cell[] = [];
    for (const c of (r[2] ?? '').matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const head = ` ${c[1]}`;
      const col = [...(/[A-Z]+/.exec(attr(head, 'r') ?? '')?.[0] ?? '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(c[2] ?? '')?.[1];
      const type = attr(head, 't');
      let value: Cell = null;
      if (type === 'inlineStr') value = texts(c[2] ?? '');
      else if (v === undefined || type === 'e') value = null;
      else if (type === 's') value = shared[Number(v)] ?? null;
      else if (type === 'b') value = v === '1';
      else if (type === 'str' || type === 'd') value = unescapeXml(v);
      else value = Number(v);
      row[col < 0 ? row.length : col] = value;
    }
    rows[Number(attr(` ${r[1]}`, 'r') ?? rows.length + 1) - 1] = Array.from(row, (x) => x ?? null);
  }
  return Array.from(rows, (r) => r ?? []);
}

const EPOCH = Date.UTC(1899, 11, 30);
/** Excel day number (or ISO text) to YYYY-MM-DD; null when it is not a sensible date. */
export function excelDate(v: Cell): string | null {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return isNaN(Date.parse(v.slice(0, 10))) ? null : v.slice(0, 10);
  if (typeof v !== 'number' || v < 1 || v > 2_900_000) return null;
  return new Date(EPOCH + Math.floor(v) * 86_400_000).toISOString().slice(0, 10);
}

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

/** connex-cash-advances-29-12-2026.xlsx */
export const fileName = (name: string, ext: string, day = new Date()) => `connex-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${day.toISOString().slice(0, 10).split('-').reverse().join('-')}.${ext}`;

/** One sheet with a bold, frozen, filterable heading row. YYYY-MM-DD text (with or without THH:MM) becomes a real Excel date, shown as DD/MM/YYYY. */
export function writeXlsx(title: string, head: string[], rows: (string | number | null | undefined)[][]): Uint8Array {
  // Excel refuses these signs in the name of a sheet.
  const name = title.replace(/[\[\]:*?/\\']/g, ' ').slice(0, 31).trim() || 'List';
  const cell = (v: string | number | null | undefined, r: number, c: number, bold = false) => {
    const ref = `${colName(c)}${r}`;
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return `<c r="${ref}" s="2"><v>${(Date.parse(v) - EPOCH) / 86_400_000}</v></c>`;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return `<c r="${ref}" s="3"><v>${(Date.parse(v + 'Z') - EPOCH) / 86_400_000}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${bold ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  };
  const widths = head.map((h, c) => Math.min(42, Math.max(h.length + 3, ...rows.slice(0, 300).map((r) => String(r[c] ?? '').length + 2))));
  const last = `${colName(head.length - 1)}${rows.length + 1}`;
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006';
  return zipSync(Object.fromEntries(Object.entries({
    '[Content_Types].xml': `<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${S}" xmlns:r="${R}"><sheets><sheet name="${esc(name)}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${esc(name)}'!$A$1:$${last.replace(/(\d+)$/, '$$$1')}</definedName></definedNames></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<styleSheet xmlns="${S}"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd\\/mm\\/yyyy"/><numFmt numFmtId="165" formatCode="dd\\/mm\\/yyyy\\ hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/><xf xfId="0" numFmtId="165" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${S}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${[head, ...rows].map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i + 1, c, i === 0)).join('')}</row>`).join('')}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`,
  }).map(([k, v]) => [k, strToU8(X + v)])));
}
