import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PDFDocument, PDFName, PDFString, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { fmtDate } from '@/lib/format';
import { CONDITIONS, itemsOf, MAX_ITEMS, total, type Company, type Waybill } from './parts';
import { LOGO_PNG } from './logo';

/** The company waybill on A4, one page each. The sections, their order and their words follow the WAYBILL-CMR sheet of the register. */

export const NAVY = rgb(7 / 255, 55 / 255, 99 / 255), ORANGE = rgb(1, 102 / 255, 0), INK = rgb(0.06, 0.12, 0.2), SOFT = rgb(0.32, 0.38, 0.46), LINE = rgb(0.62, 0.68, 0.75), TINT = rgb(0.945, 0.957, 0.973), WHITE = rgb(1, 1, 1);
const L = 30, W = 535, R = L + W;
export interface Kit { regular: Face; bold: Face; italic: Face; logo: PDFImage }

const font = (path: string) => readFile(join(process.cwd(), 'node_modules', path));

/** Liberation Sans, and DejaVu Sans for the letters it does not have, such as Ɛ and Ɔ. A sign that neither has is printed as a question mark. */
export class Face {
  private has: Set<number>; private hasSpare: Set<number>;
  constructor(private main: PDFFont, private spare: PDFFont) { this.has = new Set(main.getCharacterSet()); this.hasSpare = new Set(spare.getCharacterSet()); }
  private runs(t: string): [PDFFont, string][] {
    const out: [PDFFont, string][] = [];
    for (const c of t) {
      const n = c.codePointAt(0)!, main = this.has.has(n), f = main || !this.hasSpare.has(n) ? this.main : this.spare, ch = main || f === this.spare ? c : '?';
      const last = out[out.length - 1];
      if (last?.[0] === f) last[1] += ch; else out.push([f, ch]);
    }
    return out;
  }
  widthOfTextAtSize(t: string, size: number) { return this.runs(t).reduce((a, [f, s]) => a + f.widthOfTextAtSize(s, size), 0); }
  draw(p: PDFPage, t: string, x: number, y: number, size: number, color: typeof INK) { for (const [f, s] of this.runs(t)) { p.drawText(s, { x, y, size, font: f, color }); x += f.widthOfTextAtSize(s, size); } }
}

/** Splits a text over lines. A word that is too long for a line is cut. */
export function lines(t: string, f: Face, size: number, width: number): string[] {
  const out: string[] = [];
  for (const part of t.split('\n')) {
    let now = '';
    for (let word of part.split(/\s+/).filter(Boolean)) {
      if (now && f.widthOfTextAtSize(`${now} ${word}`, size) <= width) { now += ` ${word}`; continue; }
      if (now) { out.push(now); now = ''; }
      while (f.widthOfTextAtSize(word, size) > width && word.length > 1) {
        let n = word.length;
        while (n > 1 && f.widthOfTextAtSize(word.slice(0, n), size) > width) n--;
        out.push(word.slice(0, n)); word = word.slice(n);
      }
      now = word;
    }
    if (now) out.push(now);
  }
  return out;
}

/** Writes a text inside a box: as large as fits, and on as many lines as the box is high. Only what cannot fit at all ends in dots. */
export function write(p: PDFPage, t: string | null | undefined, x: number, top: number, w: number, h: number, f: Face, o: { size?: number; min?: number; color?: typeof INK; align?: 'left' | 'right' | 'center'; pad?: number } = {}) {
  const text = (t ?? '').normalize('NFC').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim();
  if (!text) return;
  const pad = o.pad ?? 4, room = w - 2 * pad, min = o.min ?? 5.5;
  let size = o.size ?? 9, ls = lines(text, f, size, room);
  while ((ls.length * size * 1.13 > h - 2 || (ls.length > 1 && size > 7.5)) && size > min) { size -= 0.25; ls = lines(text, f, size, room); }
  const max = Math.max(1, Math.floor((h - 2) / (size * 1.13)));
  if (ls.length > max) { ls = ls.slice(0, max); let last = ls[max - 1]!; while (last && f.widthOfTextAtSize(`${last}…`, size) > room) last = last.slice(0, -1); ls[max - 1] = `${last}…`; }
  const step = size * 1.13;
  let y = top - (h - ls.length * step) / 2 - size * 0.9;
  for (const l of ls) {
    const width = f.widthOfTextAtSize(l, size);
    f.draw(p, l, o.align === 'right' ? x + w - pad - width : o.align === 'center' ? x + (w - width) / 2 : x + pad, y, size, o.color ?? INK);
    y -= step;
  }
}

function sheet(doc: PDFDocument, k: Kit, w: Waybill, co: Company) {
  const p = doc.addPage([595.28, 841.89]);
  let y = 816;
  const items = itemsOf(w), count = Math.max(3, items.length);
  // At least three lines of goods, so that something can still be written in by hand. More goods make every line a little lower, so that it stays one page.
  const tight = (count - 3) / (MAX_ITEMS - 3);
  const box = (x: number, top: number, bw: number, h: number, fill?: typeof INK) => p.drawRectangle({ x, y: top - h, width: bw, height: h, borderColor: LINE, borderWidth: 0.6, color: fill });
  const band = (t: string) => { p.drawRectangle({ x: L, y: y - 15, width: W, height: 15, color: NAVY }); write(p, t, L, y, W, 15, k.bold, { size: 8.5, color: WHITE, pad: 5 }); y -= 15; };
  const A = 104, B = W / 2 - A;
  /** One line of the form: label, value, label, value. Without a second label the value takes the whole width. */
  const row = (a: string, av: string | null, b?: string, bv?: string | null, high = 18) => {
    const h = high - 2.6 * tight;
    box(L, y, A, h, TINT); write(p, a, L, y, A, h, k.bold, { size: 7.5 });
    const wide = b === undefined;
    box(L + A, y, wide ? W - A : B, h); write(p, av, L + A, y, wide ? W - A : B, h, k.regular);
    if (!wide) { box(L + W / 2, y, A, h, TINT); write(p, b, L + W / 2, y, A, h, k.bold, { size: 7.5 }); box(L + W / 2 + A, y, B, h); write(p, bv, L + W / 2 + A, y, B, h, k.regular); }
    y -= h;
  };
  const day = (v: string | null) => (v ? fmtDate(v) : null);

  // Heading
  p.drawImage(k.logo, { x: L, y: y - 58, width: 57, height: 58 });
  write(p, 'CONNEX AFRICA', L + 68, y, 260, 20, k.bold, { size: 16, color: NAVY, pad: 0 });
  write(p, 'Customs Clearing, Freight Forwarding & Logistics', L + 68, y - 19, 290, 12, k.bold, { size: 8.5, pad: 0 });
  write(p, 'TDC Towers, 6th Floor (A-Wing), Salifu Dagati Ext., Community 2, Tema, Ghana', L + 68, y - 31, 310, 12, k.regular, { size: 8, pad: 0, color: SOFT });
  write(p, 'Tel: +233 30 3211 002 / 3   Web: www.connexafrica.com', L + 68, y - 43, 310, 12, k.regular, { size: 8, pad: 0, color: SOFT });
  for (const [i, [n, v]] of [['Company Reg. No.', co.reg_no], ['TIN / VAT No.', co.tin]].entries()) {
    box(R - 150, y - i * 26, 150, 26, TINT); write(p, n, R - 150, y - i * 26, 150, 11, k.bold, { size: 6.5, color: SOFT }); write(p, v, R - 150, y - 10 - i * 26, 150, 15, k.regular, { size: 9 });
  }
  y -= 66;
  p.drawRectangle({ x: L, y: y - 22, width: W * 0.54, height: 22, color: NAVY });
  write(p, 'WAYBILL (CMR) · PROOF OF DELIVERY', L, y, W * 0.54, 22, k.bold, { size: 12, color: WHITE, pad: 6 });
  p.drawRectangle({ x: L + W * 0.54, y: y - 22, width: W * 0.46, height: 22, color: ORANGE });
  write(p, `POD No.: ${w.waybill_no}`, L + W * 0.54, y, W * 0.46, 22, k.bold, { size: 10.5, color: INK, pad: 6 });
  y -= 28;

  band('SECTION A: JOB & CUSTOMS CLEARANCE REFERENCE');
  row('Job / File Reference', w.job_ref, 'Date of Delivery', day(w.delivery_date));
  row('Client / Importer', w.client, 'Client Ref. / Order No.', w.client_ref);
  row('Bill of Entry No.', w.declaration_no, 'Date of Customs Release', day(w.release_date));
  row('B/L / AWB / CN No.', w.bl_no, 'Vessel / Flight / Truck', w.vessel);
  row('Port / Point of Discharge', w.discharge_point, 'Terminal / Depot / Warehouse', w.terminal);
  y -= 6;
  band('SECTION B: CONSIGNOR & CONSIGNEE');
  row('Consignor / Shipper', w.shipper, 'Importer / Receiver', w.receiver, 22);
  row('Telephone / Email', w.receiver_phone, 'Consignee Contact Person', w.receiver_contact);
  row('Delivery Address', w.delivery_address, undefined, undefined, 24);
  y -= 6;
  band('SECTION C: TRANSPORT, CONTAINER & SEAL DETAILS');
  row('Transporter / Haulier', w.transporter, 'Vehicle & Trailer Reg. No.', w.truck_no);
  row('Driver Name', w.driver_name, 'Driver Mobile No.', w.driver_phone);
  row('Driver Licence / ID No.', w.driver_id_no, 'Container Size / Type', w.container_size);
  row('Container No. 1', w.container_no, 'Container No. 2', w.container_no_2);
  row('Seal No(s). on Departure', w.seal_departure, 'Seal No(s). on Arrival', w.seal_arrival);
  y -= 6;

  band('SECTION D: DESCRIPTION OF GOODS DELIVERED');
  const cols: [string, number, 'left' | 'right' | 'center'][] = [['#', 20, 'center'], ['Marks & Numbers', 92, 'left'], ['Description of Goods', 191, 'left'], ['No. of Pkgs', 54, 'right'], ['Package Type', 62, 'left'], ['Gross Weight (kg)', 62, 'right'], ['Volume (CBM)', 54, 'right']];
  const line = (cells: (string | null | undefined)[], h: number, f: Face, fill?: typeof INK, size = 8.5) => { let x = L; cells.forEach((c, i) => { const [, cw, align] = cols[i]!; box(x, y, cw, h, fill); write(p, c, x, y, cw, h, f, { size, align, pad: 3 }); x += cw; }); y -= h; };
  const n = (v?: number | null) => (v == null ? null : v.toLocaleString('en-GB', { maximumFractionDigits: 3 }));
  line(cols.map((c) => c[0]), 16, k.bold, TINT, 7);
  const h = 18 - 4.5 * tight;
  for (let i = 0; i < count; i++) { const g = items[i]; line(g ? [String(i + 1), g.marks, g.goods, n(g.pkgs), g.type, n(g.kg), n(g.cbm)] : cols.map(() => null), h, k.regular); }
  line([null, 'TOTAL', null, n(total(items, 'pkgs')), null, n(total(items, 'kg')), n(total(items, 'cbm'))], 16, k.bold, TINT);
  y -= 6;

  band('SECTION E: CONDITION OF CARGO ON DELIVERY');
  box(L, y, W, 60);
  CONDITIONS.forEach((c, i) => {
    const x = L + (i % 2) * (W / 2) + 7, top = y - 3 - Math.floor(i / 2) * 14;
    p.drawRectangle({ x, y: top - 11, width: 8.5, height: 8.5, borderColor: INK, borderWidth: 0.8 });
    if (w.conditions.includes(c)) { p.drawLine({ start: { x: x + 1.6, y: top - 7 }, end: { x: x + 3.6, y: top - 9.4 }, thickness: 1.4, color: INK }); p.drawLine({ start: { x: x + 3.6, y: top - 9.4 }, end: { x: x + 7.4, y: top - 3.8 }, thickness: 1.4, color: INK }); }
    write(p, c, x + 13, top, 220, 13, k.regular, { size: 8.5, pad: 0 });
  });
  y -= 60;
  const note = 30 - 9 * tight;
  box(L, y, W, note); write(p, 'Remarks:', L, y, 48, 14, k.bold, { size: 7.5 }); write(p, w.remarks, L + 44, y, W - 44, note, k.regular, { size: 8.5 });
  y -= note + 6;

  band('SECTION F: DECLARATION & ACKNOWLEDGEMENT OF RECEIPT');
  box(L, y, W, 36);
  write(p, `The consignee acknowledges receipt of the goods in Section D in the quantity and condition recorded in Section E. Where no exception is noted, the goods are accepted as delivered complete and in apparent good order. Claims for shortage or damage must be noted on this document at delivery and confirmed in writing to Connex Africa within ${co.claim_days} days.`, L, y, W, 36, k.italic, { size: 7.5, pad: 5 });
  y -= 36;
  const who: [string, string, string | null][] = [['DELIVERED BY', 'Driver / Transporter', w.driver_name], ['RECEIVED BY', 'Consignee / Authorised Representative', w.received_by], ['VERIFIED BY', 'Connex Africa Operations Officer', w.officer_name]];
  const cw = W / 3, bottom = 26, tall = y - bottom;
  who.forEach(([t, sub, name], i) => {
    const x = L + i * cw;
    box(x, y, cw, tall); box(x, y, cw, 26, TINT);
    write(p, t, x, y - 1, cw, 13, k.bold, { size: 8.5 }); write(p, sub, x, y - 13, cw, 12, k.regular, { size: 7, color: SOFT });
    ['Name:', 'Signature:', 'Date & Time:'].forEach((lab, j) => {
      const top = y - 28 - j * 19;
      write(p, lab, x, top, 52, 18, k.bold, { size: 7.5 });
      if (j === 0) write(p, name, x + 50, top, cw - 54, 17, k.regular, { size: 8.5, pad: 2 });
      p.drawLine({ start: { x: x + 52, y: top - 16 }, end: { x: x + cw - 6, y: top - 16 }, thickness: 0.5, color: LINE });
    });
    write(p, 'Official Stamp:', x, y - 85, cw, 14, k.bold, { size: 7.5 });
  });
  write(p, w.waybill_no, L, bottom - 2, W, 12, k.regular, { size: 6.5, color: SOFT, align: 'right', pad: 0 });
}

/** The fonts and the logo of the company papers, put in this PDF. */
export async function makeKit(doc: PDFDocument): Promise<Kit> {
  doc.registerFontkit(fontkit);
  const embed = async (path: string) => doc.embedFont(await font(path), { subset: true });
  const own = (n: string) => embed(`pdfjs-dist/standard_fonts/LiberationSans-${n}.ttf`), spare = (n: string) => embed(`dejavu-fonts-ttf/ttf/DejaVuSansCondensed${n}.ttf`);
  const [regular, bold, italic, more, moreBold] = await Promise.all([own('Regular'), own('Bold'), own('Italic'), spare(''), spare('-Bold')]);
  return { regular: new Face(regular, more), bold: new Face(bold, moreBold), italic: new Face(italic, more), logo: await doc.embedPng(Buffer.from(LOGO_PNG, 'base64')) };
}

/** One PDF with a page for each waybill. print = the print window opens by itself. */
export async function waybillPdf(list: Waybill[], co: Company, print: boolean): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const kit = await makeKit(doc);
  for (const w of list) sheet(doc, kit, w, co);
  doc.setTitle(list.length === 1 ? `Waybill ${list[0]!.waybill_no}` : `${list.length} waybills`, { showInWindowTitleBar: true });
  doc.setAuthor('Connex Africa'); doc.setCreator('CONNEX Operations');
  if (print) doc.catalog.set(PDFName.of('OpenAction'), doc.context.obj({ Type: 'Action', S: 'JavaScript', JS: PDFString.of('this.print(true);') }));
  return doc.save();
}
