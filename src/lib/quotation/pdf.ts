import 'server-only';
import { PDFDocument, PDFName, PDFString, type PDFPage } from 'pdf-lib';
import { exact, fmtDate } from '@/lib/format';
import type { Company } from '@/lib/waybill/parts';
import { INK, LINE, lines as wrap, makeKit, NAVY, ORANGE, SOFT, TINT, WHITE, write } from '@/lib/waybill/pdf';
import { incotermName, linesOf, lineSum, totals, type Quotation } from './parts';

const L = 36, W = 523, R = L + W, FOOT = 48;
const plain = (t?: string | null) => (t ?? '').normalize('NFC').replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim();

/** The quotation for the client, on as many A4 pages as it needs. Our cost, profit and notes are never given to this page. */
export async function quotationPdf(q: Quotation, by: string | null, co: Company, print: boolean): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), k = await makeKit(doc), cur = q.currency.trim();
  const m = (v: number) => exact(v, cur), no = q.revision > 1 ? `${q.quote_no} · Revision ${q.revision}` : q.quote_no;
  let p: PDFPage, y = 0;
  const page = () => { p = doc.addPage([595.28, 841.89]); y = 800; };
  const need = (h: number) => { if (y - h < FOOT + 14) { page(); return true; } return false; };
  const para = (title: string, t: string | null) => {
    const text = plain(t); if (!text) return;
    const ls = text.split('\n').flatMap((part) => (part.trim() ? wrap(part, k.regular, 9, W) : ['']));
    need(40); y -= 14; write(p, title, L, y, W, 14, k.bold, { size: 9.5, color: NAVY, pad: 0 }); y -= 16;
    for (const l of ls) { need(13); if (l) k.regular.draw(p, l, L, y - 9, 9, INK); y -= 12.5; }
  };

  page();
  p!.drawImage(k.logo, { x: L, y: y - 58, width: 57, height: 58 });
  write(p!, 'CONNEX AFRICA', L + 68, y, 260, 20, k.bold, { size: 16, color: NAVY, pad: 0 });
  write(p!, 'Customs Clearing, Freight Forwarding & Logistics', L + 68, y - 19, 290, 12, k.bold, { size: 8.5, pad: 0 });
  write(p!, 'TDC Towers, 6th Floor (A-Wing), Salifu Dagati Ext., Community 2, Tema, Ghana', L + 68, y - 31, 310, 12, k.regular, { size: 8, pad: 0, color: SOFT });
  write(p!, 'Tel: +233 30 3211 002 / 3   Web: www.connexafrica.com', L + 68, y - 43, 310, 12, k.regular, { size: 8, pad: 0, color: SOFT });
  write(p!, [co.reg_no && `Reg. no. ${co.reg_no}`, co.tin && `TIN ${co.tin}`].filter(Boolean).join('\n'), R - 140, y, 140, 26, k.regular, { size: 8, pad: 0, color: SOFT, align: 'right' });
  y -= 72;
  p!.drawRectangle({ x: L, y: y - 26, width: W, height: 26, color: NAVY });
  p!.drawRectangle({ x: L, y: y - 28.5, width: W, height: 2.5, color: ORANGE });
  write(p!, q.status === 'Draft' ? 'QUOTATION · DRAFT' : 'QUOTATION', L, y, 250, 26, k.bold, { size: 14, color: WHITE, pad: 8 });
  write(p!, no, L + 250, y, W - 250, 26, k.bold, { size: 11, color: WHITE, pad: 8, align: 'right' });
  y -= 42;

  // Left the client, right the dates.
  const who = [q.client, q.contact && `Attention: ${q.contact}`, q.phone, q.email].map(plain).filter(Boolean), top = y;
  write(p!, 'PREPARED FOR', L, y, 200, 12, k.bold, { size: 7.5, color: SOFT, pad: 0 }); y -= 14;
  who.forEach((t, i) => { for (const l of wrap(t, i ? k.regular : k.bold, i ? 9 : 11, 290)) { (i ? k.regular : k.bold).draw(p, l, L, y - 10, i ? 9 : 11, INK); y -= i ? 12.5 : 15; } });
  const dates: [string, string][] = [['Date', fmtDate(q.sent_on ?? new Date().toISOString().slice(0, 10))], ...(q.valid_until ? [['Valid until', fmtDate(q.valid_until)] as [string, string]] : []), ['Currency', cur], ...(by ? [['Prepared by', by] as [string, string]] : [])];
  let ry = top;
  for (const [a, b] of dates) { write(p!, a, R - 200, ry, 75, 15, k.regular, { size: 9, color: SOFT, pad: 0 }); write(p!, b, R - 125, ry, 125, 15, k.bold, { size: 9, pad: 0, align: 'right' }); ry -= 15; }
  y = Math.min(y, ry) - 12;

  // The job
  const job = ([['Service', q.service], ['From', q.route_from], ['To', q.route_to], ['Incoterm', incotermName(q.incoterm)], ['Cargo', q.cargo], ['Containers / volume', q.volume]] as [string, string | null][]).filter(([, v]) => plain(v));
  for (const [a, b] of job) {
    const ls = wrap(plain(b), k.regular, 9, W - 128), h = Math.max(18, ls.length * 12 + 6); need(h);
    p!.drawRectangle({ x: L, y: y - h, width: 116, height: h, color: TINT, borderColor: LINE, borderWidth: 0.5 }); p!.drawRectangle({ x: L + 116, y: y - h, width: W - 116, height: h, borderColor: LINE, borderWidth: 0.5 });
    write(p!, a, L, y, 116, h, k.bold, { size: 8.5, pad: 6 }); ls.forEach((l, i) => k.regular.draw(p, l, L + 122, y - 12 - i * 12, 9, INK)); y -= h;
  }
  if (job.length) y -= 14;

  // The prices
  const cols: [string, number, 'left' | 'right'][] = [['#', 22, 'left'], ['Description', 241, 'left'], ['Unit', 62, 'left'], ['Qty', 42, 'right'], ['Unit price', 76, 'right'], ['Amount', 80, 'right']];
  const head = () => { let x = L; p.drawRectangle({ x: L, y: y - 18, width: W, height: 18, color: NAVY }); for (const [t, w, align] of cols) { write(p, t, x, y, w, 18, k.bold, { size: 8.5, color: WHITE, align, pad: 5 }); x += w; } y -= 18; };
  need(60); head();
  const list = linesOf(q), t = totals(list, cur, q.fx_rate, q.tax_pct), someFree = q.tax_pct > 0 && list.some((l) => !l.tx);
  list.forEach((l, i) => {
    const d = wrap(plain(l.d) + (someFree && !l.tx ? ' *' : ''), k.regular, 9, 231), h = Math.max(18, d.length * 12 + 6);
    if (need(h)) head();
    if (i % 2) p.drawRectangle({ x: L, y: y - h, width: W, height: h, color: TINT });
    p.drawLine({ start: { x: L, y: y - h }, end: { x: R, y: y - h }, thickness: 0.5, color: LINE });
    const cells = [String(i + 1), null, plain(l.unit), l.qty.toLocaleString('en-GB', { maximumFractionDigits: 3 }), m(l.price), m(lineSum(l, cur, q.fx_rate).price)]; let x = L;
    cells.forEach((c, j) => { const [, w, align] = cols[j]!; if (c) write(p, c, x, y, w, h, k.regular, { size: 9, align, pad: 5 }); x += w; });
    d.forEach((s, j) => k.regular.draw(p, s, L + 27, y - 12 - j * 12, 9, INK)); y -= h;
  });
  const sum = (a: string, v: number, big = false) => { const h = big ? 24 : 18; need(h); if (big) p.drawRectangle({ x: R - 245, y: y - h, width: 245, height: h, color: NAVY }); write(p, a, R - 245, y, 125, h, k.bold, { size: big ? 10.5 : 9, color: big ? WHITE : INK, pad: 6 }); write(p, m(v), R - 120, y, 120, h, k.bold, { size: big ? 11 : 9, color: big ? WHITE : INK, align: 'right', pad: 5 }); y -= h; };
  need(q.tax_pct > 0 ? 66 : 30); y -= 6;
  if (q.tax_pct > 0) { sum('Subtotal', t.price); sum(`Tax ${q.tax_pct}%`, t.tax); }
  sum('TOTAL', t.total, true);
  if (someFree) { need(16); write(p!, `* No tax is charged on this line.`, L, y, W, 14, k.regular, { size: 8, color: SOFT, pad: 0 }); y -= 14; }

  para('Terms and conditions', q.terms);
  const pages = doc.getPages();
  pages.forEach((g, i) => {
    g.drawLine({ start: { x: L, y: FOOT }, end: { x: R, y: FOOT }, thickness: 0.5, color: LINE });
    write(g, `Connex Africa · ${q.quote_no}`, L, FOOT - 4, 300, 12, k.regular, { size: 7.5, color: SOFT, pad: 0 });
    write(g, `Page ${i + 1} of ${pages.length}`, R - 100, FOOT - 4, 100, 12, k.regular, { size: 7.5, color: SOFT, pad: 0, align: 'right' });
  });
  doc.setTitle(`Quotation ${q.quote_no}`, { showInWindowTitleBar: true }); doc.setAuthor('Connex Africa'); doc.setCreator('CONNEX Operations');
  if (print) doc.catalog.set(PDFName.of('OpenAction'), doc.context.obj({ Type: 'Action', S: 'JavaScript', JS: PDFString.of('this.print(true);') }));
  return doc.save();
}
