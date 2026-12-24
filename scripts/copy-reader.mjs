// Copies the files that read documents (PDF and scan reading) from node_modules to public/reader,
// so documents are read in the browser and nothing is fetched from, or sent to, another company.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
const req = createRequire(import.meta.url);
const dir = (p) => dirname(req.resolve(`${p}/package.json`));
const out = join(import.meta.dirname, '..', 'public', 'reader');
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'ocr'), { recursive: true });
const pdf = dir('pdfjs-dist'), core = join(dir('tesseract.js'), '..', 'tesseract.js-core');
cpSync(join(pdf, 'legacy/build/pdf.worker.min.mjs'), join(out, 'pdf.worker.min.mjs'));
for (const d of ['cmaps', 'standard_fonts', 'wasm']) cpSync(join(pdf, d), join(out, d), { recursive: true });
cpSync(join(dir('tesseract.js'), 'dist/worker.min.js'), join(out, 'ocr/worker.min.js'));
for (const f of ['', '-simd', '-relaxedsimd']) cpSync(join(core, `tesseract-core${f}-lstm.wasm.js`), join(out, `ocr/tesseract-core${f}-lstm.wasm.js`));
cpSync(join(dir('@tesseract.js-data/eng'), '4.0.0_best_int/eng.traineddata.gz'), join(out, 'ocr/eng.traineddata.gz'));
