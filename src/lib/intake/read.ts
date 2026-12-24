'use client';
import { strFromU8, unzipSync } from 'fflate';
import { readXlsx, unescapeXml } from '../xlsx';
import { extract, toPage, type Extracted, type Page, type Seg } from './extract';

/** Everything here runs in the employee's browser: the papers are read on their own computer. */
export interface Dropped { path: string; file: File }
export interface Read extends Extracted { note?: string }

const MAX_PAGES = 6, OCR_PAGES = 3;
/** Long side in dots: the small labels in the boxes of a BL need about 290 dots an inch. */
const SCAN = 3400;
const ext = (n: string) => n.toLowerCase().split('.').pop() ?? '';
export const JUNK = /(^|\/)(\.|~\$|__MACOSX\/)|(^|\/)(thumbs\.db|desktop\.ini)$/i;

const TYPES: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff', txt: 'text/plain', csv: 'text/csv', html: 'text/html', htm: 'text/html', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
const asFile = (bytes: Uint8Array, name: string) => new File([bytes as BlobPart], name.split('/').pop()!, { type: TYPES[ext(name)] ?? 'application/octet-stream' });

/** Zip files and emails are opened, so the papers inside are sorted like the others. */
export async function unpack(items: Dropped[], depth = 0): Promise<Dropped[]> {
  const out: Dropped[] = [];
  for (const it of items) {
    if (JUNK.test(it.path) || !it.file.size) continue;
    const kind = ext(it.path);
    try {
      if (kind === 'zip' && depth < 2) {
        let total = 0;
        const zip = unzipSync(new Uint8Array(await it.file.arrayBuffer()), { filter: (f) => !JUNK.test(f.name) && !f.name.endsWith('/') && f.originalSize < 40e6 && (total += f.originalSize) < 400e6 });
        const base = it.path.replace(/\.zip$/i, '');
        out.push(...await unpack(Object.entries(zip).map(([n, b]) => ({ path: `${base}/${n}`, file: asFile(b, n) })), depth + 1));
        continue;
      }
      if (kind === 'eml' && depth < 2) {
        const mail = readMail(strFromU8(new Uint8Array(await it.file.arrayBuffer()), true));
        out.push(it);
        const base = it.path.replace(/\.eml$/i, '');
        out.push(...await unpack(mail.files.map((f) => ({ path: `${base}/${f.name}`, file: asFile(f.bytes, f.name) })), depth + 1));
        continue;
      }
    } catch { /* damaged file: keep it as it is */ }
    out.push(it);
  }
  return out;
}

function decode(body: string, enc: string): Uint8Array {
  if (/base64/i.test(enc)) return Uint8Array.from(atob(body.replace(/[^A-Za-z0-9+/=]/g, '')), (c) => c.charCodeAt(0));
  const s = /quoted/i.test(enc) ? body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) : body;
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
const word = (s: string) => s.replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_, _c, e, t) => new TextDecoder().decode(decode(e.toLowerCase() === 'q' ? t.replace(/_/g, ' ') : t, e.toLowerCase() === 'b' ? 'base64' : 'quoted')));
export function readMail(raw: string): { text: string; files: { name: string; bytes: Uint8Array }[] } {
  const files: { name: string; bytes: Uint8Array }[] = [];
  const texts: string[] = [];
  const part = (src: string, level: number) => {
    const cut = /\r?\n\r?\n/.exec(src);
    const head = src.slice(0, cut?.index ?? src.length).replace(/\r?\n[ \t]+/g, ' '), body = cut ? src.slice(cut.index + cut[0].length) : '';
    const h = (n: string) => new RegExp(`^${n}:\\s*(.*)$`, 'im').exec(head)?.[1] ?? '';
    if (level === 0) texts.push(`Subject: ${word(h('subject'))}`);
    const type = h('content-type'), b = /boundary="?([^";]+)"?/i.exec(type)?.[1];
    if (b && level < 6) { src.split(`--${b}`).slice(1, -1).forEach((p) => part(p.replace(/^\r?\n/, ''), level + 1)); return; }
    const name = word(/(?:file)?name\*?="?(?:utf-8'')?([^";\r\n]+)"?/i.exec(`${h('content-disposition')};${type}`)?.[1] ?? '');
    const bytes = decode(body, h('content-transfer-encoding'));
    if (name && !/^image\/(gif)/i.test(type) && !(/^image/i.test(type) && bytes.length < 15000)) files.push({ name: name.replace(/[/\\]/g, '_'), bytes });
    else if (/^text\/plain/i.test(type) || !type) texts.push(new TextDecoder().decode(bytes));
    else if (/^text\/html/i.test(type) && texts.length < 2) texts.push(fromHtml(new TextDecoder().decode(bytes)));
  };
  part(raw, 0);
  return { text: texts.join('\n'), files };
}
const fromHtml = (h: string) => unescapeXml(h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<\/t[dh]>/gi, '\t').replace(/<(br|\/p|\/tr|\/div|\/h\d|\/li)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/&nbsp;/g, ' ').replace(/\n\s*\n+/g, '\n');

// ── PDF ──────────────────────────────────────────────────────────────────
type Pdfjs = typeof import('pdfjs-dist');
let pdfjs: Promise<Pdfjs> | null = null;
const loadPdfjs = () => (pdfjs ??= import('pdfjs-dist/legacy/build/pdf.mjs').then((m) => { m.GlobalWorkerOptions.workerSrc = '/reader/pdf.worker.min.mjs'; return m as unknown as Pdfjs; }));

/** Words with a position to lines and columns. A gap wider than about two letters starts a new column. */
export function layout(words: { x: number; y: number; w: number; h: number; t: string }[]): Page {
  const lines: { y: number; h: number; ws: typeof words }[] = [];
  for (const w of [...words].filter((x) => x.t.trim()).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const l = lines.findLast((o) => Math.abs(o.y - w.y) < Math.max(o.h, w.h) * 0.5);
    if (l) l.ws.push(w); else lines.push({ y: w.y, h: w.h || 8, ws: [w] });
  }
  return lines.sort((a, b) => a.y - b.y).map((l) => {
    const segs: Seg[] = [];
    for (const w of l.ws.sort((a, b) => a.x - b.x)) {
      const last = segs.at(-1), gap = last ? w.x - last.x1 : 0;
      if (last && gap < (w.h || 8) * 1.1) { last.t += (gap > (w.h || 8) * 0.12 && !last.t.endsWith(' ') ? ' ' : '') + w.t; last.x1 = Math.max(last.x1, w.x + w.w); }
      else segs.push({ x0: w.x, x1: w.x + w.w, t: w.t });
    }
    return segs.map((s) => ({ ...s, t: s.t.replace(/\s+/g, ' ').trim() })).filter((s) => s.t);
  });
}

async function readPdf(file: File): Promise<{ pages: Page[]; note?: string }> {
  const lib = await loadPdfjs();
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), cMapUrl: '/reader/cmaps/', cMapPacked: true, standardFontDataUrl: '/reader/standard_fonts/', wasmUrl: '/reader/wasm/' });
  const doc = await task.promise;
  try {
    const pages: Page[] = [];
    let scanned = 0;
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      const view = page.getViewport({ scale: 1 });
      const words = (await page.getTextContent()).items.flatMap((i) => {
        if (!('str' in i) || !i.str) return [];
        const [x, y] = view.convertToViewportPoint(i.transform[4], i.transform[5]) as [number, number];
        const h = Math.hypot(i.transform[2], i.transform[3]) || i.height || 8;
        return [{ x, y, w: i.width, h, t: i.str }];
      });
      if (words.reduce((a, w) => a + w.t.trim().length, 0) >= 60) { pages.push(layout(words)); continue; }
      if (scanned >= OCR_PAGES) continue;
      scanned++;
      const big = page.getViewport({ scale: Math.min(5, SCAN / Math.max(view.width, view.height)) });
      const canvas = document.createElement('canvas');
      canvas.width = big.width; canvas.height = big.height;
      await page.render({ canvas, viewport: big }).promise;
      pages.push(await ocr(canvas));
      canvas.width = 0;
    }
    return { pages, note: [scanned ? 'Scan: check the numbers' : '', doc.numPages > MAX_PAGES ? `first ${MAX_PAGES} of ${doc.numPages} pages read` : ''].filter(Boolean).join('; ') || undefined };
  } finally { await task.destroy(); }
}

// ── Scans and photos ─────────────────────────────────────────────────────
type Ocr = { setParameters: (p: object) => Promise<unknown>; recognize: (img: HTMLCanvasElement, o: object, out: object) => Promise<{ data: { blocks: { paragraphs: { lines: { words: { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }[] }[] }[] }[] | null } }>; terminate: () => Promise<unknown> };
let engine: Promise<Ocr> | null = null;
const loadOcr = () => (engine ??= import('tesseract.js').then((t) => t.createWorker('eng', 1, { workerPath: '/reader/ocr/worker.min.js', corePath: '/reader/ocr', langPath: '/reader/ocr', workerBlobURL: false, gzip: true })) as unknown as Promise<Ocr>);
/** Frees the memory used for reading scans. */
export async function closeReader() { const e = engine; engine = null; if (e) await (await e.catch(() => null))?.terminate(); }

async function ocr(canvas: HTMLCanvasElement): Promise<Page> {
  const worker = await loadOcr();
  const words: { x: number; y: number; w: number; h: number; t: string }[] = [];
  // Forms are boxes of loose text, so look for text anywhere (11) first. The normal way (3) then adds what was missed.
  for (const mode of ['11', '3']) {
    await worker.setParameters({ tessedit_pageseg_mode: mode });
    const { data } = await worker.recognize(canvas, { rotateAuto: true }, { blocks: true, text: false });
    const got = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))).filter((w) => w.confidence > (mode === '11' ? 25 : 45))
      .map((w) => ({ x: w.bbox.x0, y: (w.bbox.y0 + w.bbox.y1) / 2, w: w.bbox.x1 - w.bbox.x0, h: w.bbox.y1 - w.bbox.y0, t: w.text }));
    const had = [...words];
    words.push(...got.filter((g) => !had.some((o) => g.x < o.x + o.w && g.x + g.w > o.x && Math.abs(g.y - o.y) < (g.h + o.h) / 2)));
  }
  // Letter height varies word by word on a scan; use the usual one so columns are cut evenly.
  const mid = words.map((w) => w.h).sort((a, b) => a - b)[Math.floor(words.length / 2)] ?? 20;
  return layout(words.map((w) => ({ ...w, h: mid })));
}

async function readImage(file: File): Promise<Page> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(2.5, Math.max(0.3, SCAN / Math.max(bmp.width, bmp.height)));
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width * scale; canvas.height = bmp.height * scale;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return ocr(canvas);
}

function readDocx(bytes: Uint8Array): string {
  const xml = Object.entries(unzipSync(bytes, { filter: (f) => /^word\/(document|header\d*)\.xml$/.test(f.name) && f.originalSize < 50e6 })).sort(([a], [b]) => (a.includes('header') ? -1 : 0) - (b.includes('header') ? -1 : 0)).map(([, b]) => strFromU8(b)).join('\n');
  return unescapeXml(xml.replace(/<\/w:tc>/g, '\t').replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*>|<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')).replace(/\n\t/g, '\t');
}

/** Reads one paper. It never fails: a paper that cannot be read is still filed, with a note. */
export async function readPaper({ path, file }: Dropped): Promise<Read> {
  const kind = ext(path);
  let pages: Page[] = [], note: string | undefined;
  try {
    if (kind === 'pdf' || file.type === 'application/pdf') ({ pages, note } = await readPdf(file));
    else if (/^(png|jpe?g|webp|bmp)$/.test(kind) || /^image\/(png|jpeg|webp|bmp)/.test(file.type)) { pages = [await readImage(file)]; note = 'Photo or scan: check the numbers'; }
    else if (kind === 'docx') pages = [toPage(readDocx(new Uint8Array(await file.arrayBuffer())))];
    else if (kind === 'xlsx' || kind === 'xlsm') pages = readXlsx(new Uint8Array(await file.arrayBuffer())).slice(0, 4).map((s) => toPage(s.rows.slice(0, 400).map((r) => r.map((c) => c ?? '').join('\t')).join('\n')));
    else if (kind === 'eml') pages = [toPage(readMail(strFromU8(new Uint8Array(await file.arrayBuffer()), true)).text)];
    else if (/^(txt|csv|html?|xml)$/.test(kind)) { const t = await file.text(); pages = [toPage(/^html?$/.test(kind) ? fromHtml(t) : t)]; }
    else note = `The system cannot read .${kind} files. It is filed by its name; type the details yourself.`;
  } catch (e) {
    note = /password/i.test(String((e as Error)?.name)) ? 'This PDF is locked with a password, so it could not be read.' : 'This file could not be read. It is filed by its name.';
  }
  const x = extract(pages, path);
  if (!note && !pages.flat().length) note = 'No text found in this file.';
  // An email is not a shipping paper itself, even when it talks about one.
  if (kind === 'eml') return { ...x, type: 'Other', sure: true, note };
  return { ...x, note };
}
