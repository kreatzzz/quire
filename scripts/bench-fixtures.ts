// Builds large, deterministic PDFs for `bun run bench`: `bun scripts/bench-fixtures.ts`.
// Writes fixtures/out/bench/text-20.pdf, text-1000.pdf (1.6 MB) and images-150.pdf (56 MB, 53 MiB, so it
// is also the 50 MB+ case). Skips files that already exist.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import * as mupdf from "mupdf";

const DIR = "fixtures/out/bench";
mkdirSync(DIR, { recursive: true });

// Seeded PRNG so every run (and every machine) produces identical files.
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS =
  "the quire was the working unit of the medieval scriptorium a few sheets folded together and sewn as one binders gathered quires into books and readers rarely noticed the seams a good viewer should feel the same way".split(
    " ",
  );
const A4: [number, number, number, number] = [0, 0, 595, 842];
const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);

function save(name: string, doc: mupdf.PDFDocument) {
  const buf = doc.saveToBuffer("compress").asUint8Array();
  writeFileSync(`${DIR}/${name}`, buf);
  console.log(`${name}: ${doc.countPages()} pages, ${(buf.length / 1e6).toFixed(1)} MB`);
}

function textPdf(pages: number) {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Times-Roman"));
  const bold = doc.addSimpleFont(new mupdf.Font("Helvetica-Bold"));
  const res = doc.addObject({ Font: { F1: font, F2: bold } });
  const rand = rng(1);
  for (let p = 0; p < pages; p++) {
    let s = `BT /F2 16 Tf 72 780 Td (${esc(`Chapter ${p + 1}`)}) Tj ET\nBT /F1 10.5 Tf 13 TL 72 750 Td\n`;
    for (let line = 0; line < 50; line++) {
      let text = "";
      while (text.length < 92) text += WORDS[Math.floor(rand() * WORDS.length)] + " ";
      s += `(${esc(text.trim())}) '\n`;
    }
    s += `ET\nBT /F1 9 Tf 290 40 Td (${p + 1}) Tj ET`;
    doc.insertPage(-1, doc.addPage(A4, 0, res, s));
  }
  return doc;
}

// Scan-like pages: a full-page JPEG each, smooth content with grain so it doesn't compress to nothing.
function imagePdf(pages: number, w: number, h: number, grain: number, quality: number) {
  const doc = new mupdf.PDFDocument();
  const rand = rng(2);
  for (let p = 0; p < pages; p++) {
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
    const px = pix.getPixels();
    const fx = 0.004 + rand() * 0.01;
    const fy = 0.003 + rand() * 0.01;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3;
        const v = 128 + 90 * Math.sin(x * fx + p) * Math.cos(y * fy);
        const n = (rand() - 0.5) * grain;
        px[i] = v + n;
        px[i + 1] = 200 - v / 3 + n;
        px[i + 2] = 255 - v + n;
      }
    const img = doc.addImage(new mupdf.Image(pix.asJPEG(quality)));
    const res = doc.addObject({ XObject: { Im0: img } });
    doc.insertPage(-1, doc.addPage(A4, 0, res, `q 595 0 0 842 0 0 cm /Im0 Do Q`));
  }
  return doc;
}

const jobs: [string, () => mupdf.PDFDocument][] = [
  ["text-20.pdf", () => textPdf(20)],
  ["text-1000.pdf", () => textPdf(1000)],
  ["images-150.pdf", () => imagePdf(150, 1240, 1754, 24, 80)], // A4 at 150 dpi
];
for (const [name, make] of jobs) {
  if (existsSync(`${DIR}/${name}`)) console.log(`${name}: exists`);
  else save(name, make());
}
