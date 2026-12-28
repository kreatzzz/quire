// Worker side of markup: shapes, text boxes, stamps, comment threads, the
// XFDF bridge, OCR text layers and word lists for compare / read aloud.
// worker.ts spreads `markupApi(ctx)` into its api, so these run on the active tab.

import * as mupdf from "mupdf";
import { eraseLeaders } from "../ocr/leaders";
import type { AnnotInfo, PageLines, Point, Rect, RGB, TextLine } from "./types";

export interface MarkupCtx {
  pdf(): mupdf.PDFDocument | null;
  pageCount(): number;
  pdfPage(i: number): mupdf.PDFPage;
  readText(i: number): mupdf.StructuredText; // with recognised text; destroy it after use
  layers: TextLayers; // recognised text of the active document
  edit<T>(label: string, fn: () => T): T;
  invalidate(i: number): void;
  fromPage(i: number, p: Point): Point;
  rectToPage(i: number, r: number[]): Rect;
  annotInfo(i: number, a: mupdf.PDFAnnotation, index: number): AnnotInfo;
}

export type ShapeKind = "Square" | "Circle" | "Line" | "Arrow";
export type ReviewState = "Accepted" | "Rejected" | "Completed" | "Cancelled" | "None";

// A comment as the panel and popover see it.
export interface Comment extends AnnotInfo {
  obj: number;
  irt?: number; // object number of the annotation this replies to
  state?: string; // review state carried by a state reply
  width?: number;
  fontSize?: number;
  created?: number;
}

// The stamp text is built by the UI (it knows the locale and author).
export interface StampSpec {
  name: string; // /Name, e.g. "Approved"
  title: string;
  sub?: string;
  color: RGB;
}

export interface Word {
  t: string;
  box: Rect; // page space
}

export type Matrix = [number, number, number, number, number, number];

// A recognised word: `box` runs from ascender to descender, `space` when another word follows on its line.
export interface TextWord extends Word {
  space?: boolean;
}

// A page ready for recognition: a grey PGM file, and how many dotted leaders were wiped from it.
export interface PagePicture {
  file: Uint8Array;
  leaders: number;
}

// XFDF-neutral annotation record. Geometry is in PDF user space, as in XFDF.
export interface XAnnot {
  type: string;
  page: number;
  name: string;
  rect: number[];
  color?: number[];
  interior?: number[];
  opacity?: number;
  width?: number;
  title?: string;
  subject?: string;
  contents?: string;
  created?: string;
  modified?: string;
  flags?: number;
  irt?: string;
  replyType?: string;
  state?: string;
  stateModel?: string;
  icon?: string;
  quads?: number[];
  ink?: number[][];
  line?: number[];
  head?: string;
  tail?: string;
  da?: string;
  justification?: number;
  intent?: string;
}

// Font names that mean bold when the font itself doesn't say so (LaTeX: CMBX, NimbusRomNo9L-Medi).
const BOLD = /bold|black|heavy|demi|cmbx|sfbx|medi(?!um)|-bd/i;

const HIDDEN = 2;
const PRINT = 4;
const NO_ZOOM = 8;
const NO_ROTATE = 16;

// ---------- text helpers ----------

const fonts = new Map<string, mupdf.Font>();
const font = (name: string) => {
  let f = fonts.get(name);
  if (!f) fonts.set(name, (f = new mupdf.Font(name)));
  return f;
};

// Width of `s` in em units of a standard-14 font.
export function measure(s: string, name = "Helvetica") {
  const f = font(name);
  let w = 0;
  for (const ch of s) w += f.advanceGlyph(f.encodeCharacter(ch));
  return w;
}

// WinAnsi bytes for the standard fonts, as a hex string. Unknown characters become "?".
const WIN: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x2c6: 0x88, 0x2030: 0x89,
  0x160: 0x8a, 0x2039: 0x8b, 0x152: 0x8c, 0x17d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95,
  0x2013: 0x96, 0x2014: 0x97, 0x2dc: 0x98, 0x2122: 0x99, 0x161: 0x9a, 0x203a: 0x9b, 0x153: 0x9c, 0x17e: 0x9e, 0x178: 0x9f,
};
export function winAnsiHex(s: string) {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    const b = (c >= 0x20 && c < 0x7f) || (c >= 0xa0 && c <= 0xff) ? c : (WIN[c] ?? 0x3f);
    out += b.toString(16).padStart(2, "0");
  }
  return `<${out}>`;
}

export const fontDict = (doc: mupdf.PDFDocument, base: string) =>
  doc.addObject({ Type: doc.newName("Font"), Subtype: doc.newName("Type1"), BaseFont: doc.newName(base), Encoding: doc.newName("WinAnsiEncoding") });

const n = (v: number) => (Math.round(v * 100) / 100).toString();
const rgb = (c: RGB) => c.map(n).join(" ");

// ---------- recognised text ----------

// An empty glyph half an em wide (scripts/glyphless.py). Every character uses it, and a
// ToUnicode map says which character is meant, so any script survives search and copy.
const GLYPHLESS = "AAEAAAAKAIAAAwAgT1MvMkWWQ+IAAAEoAAAAYGNtYXAADABzAAABkAAAADRnbHlmVRS2+AAAAcwAAAAaaGVhZGELQt8AAACsAAAANmhoZWEFegD8AAAA5AAAACRobXR4AfQAAAAAAYgAAAAGbG9jYQANAAAAAAHEAAAABm1heHAABAAGAAABCAAAACBuYW1lqb2oSQAAAegAAAB+cG9zdAADAAAAAAJoAAAAIAABAAAAAQAAS5TNs18PPPUAAwPoAAAAAAAAAAAAAAAAAAAAAAAA/zEB9ALOAAAAAwACAAAAAAAAAAEAAAOE/wYAAAH0AAAAAAH0AAEAAAAAAAAAAAAAAAAAAAABAAEAAAACAAQAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwH0AZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAACAAIAOE/wYAAAOEAPoAAAAAAAAAAAAAAAAAAAAgAAAB9AAAAAAAAAAAAAIAAAADAAAAFAADAAEAAAAUAAQAIAAAAAQABAABAAAAIP//AAAAIP///+EAAQAAAAAAAAAAAA0AAAABAAD/MQH0As4AAwAAFREhEQH0zwOd/GMAAAAAAAAGAE4AAQAAAAAAAQAJAAAAAQAAAAAAAgAHAAkAAQAAAAAABgAJAAAAAwABBAkAAQASABAAAwABBAkAAgAOACIAAwABBAkABgASABBHbHlwaGxlc3NSZWd1bGFyAEcAbAB5AHAAaABsAGUAcwBzAFIAZQBnAHUAbABhAHIAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
// CIDToGIDMap sending all 65,536 codes to glyph 1, deflated.
const TO_GLYPH_1 = "eNrtwgEJAAAAAqD6fzpoh2gaAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgBsA/wAQ";
const GLYPH_EM = 0.5;
const bytesOf = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

const utf16 = (s: string) => Array.from({ length: s.length }, (_, k) => s.charCodeAt(k).toString(16).padStart(4, "0")).join("");

// PDF stores Arabic and Hebrew in the order they are seen, left to right.
const visual = (s: string) => (/[\u0590-\u08ff\ufb1d-\ufeff]/.test(s) ? [...s].reverse().join("") : s);

// Pages of a document share one font. Undo can take the object away again, so look before reusing it.
const fontOf = new WeakMap<mupdf.PDFDocument, number>();
function glyphless(d: mupdf.PDFDocument): mupdf.PDFObject {
  const known = fontOf.get(d);
  if (known && known < d.countObjects()) {
    const ref = d.newIndirect(known);
    const base = ref.isDictionary() ? ref.get("BaseFont") : null;
    if (base?.isName() && base.asName() === "Glyphless" && ref.get("ToUnicode").isStream()) return ref;
  }
  const name = (s: string) => d.newName(s);
  const file = d.addStream(bytesOf(GLYPHLESS), {});
  const descriptor = d.addObject({
    Type: name("FontDescriptor"), FontName: name("Glyphless"), Flags: 4, FontBBox: [0, -250, 500, 900],
    ItalicAngle: 0, Ascent: 900, Descent: -250, CapHeight: 700, StemV: 80, FontFile2: file,
  });
  const cid = d.addObject({
    Type: name("Font"), Subtype: name("CIDFontType2"), BaseFont: name("Glyphless"), DW: GLYPH_EM * 1000, FontDescriptor: descriptor,
    CIDSystemInfo: { Registry: d.newString("Adobe"), Ordering: d.newString("Identity"), Supplement: 0 },
    CIDToGIDMap: d.addRawStream(bytesOf(TO_GLYPH_1), { Filter: name("FlateDecode") }),
  });
  // One range per high byte: a range may not cross it.
  const ranges = Array.from({ length: 256 }, (_, k) => k.toString(16).padStart(2, "0")).map((h) => `<${h}00> <${h}ff> <${h}00>`);
  const blocks = [0, 100, 200].map((k) => ranges.slice(k, k + 100)).map((r) => `${r.length} beginbfrange\n${r.join("\n")}\nendbfrange`);
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def /CMapType 2 def
1 begincodespacerange <0000> <ffff> endcodespacerange
${blocks.join("\n")}
endcmap CMapName currentdict /CMap defineresource pop end end`;
  const font = d.addObject({
    Type: name("Font"), Subtype: name("Type0"), BaseFont: name("Glyphless"), Encoding: name("Identity-H"),
    DescendantFonts: [cid], ToUnicode: d.addStream(cmap, {}),
  });
  fontOf.set(d, font.asIndirect());
  return font;
}

// Invisible (render mode 3) text, one run per word, stretched to its box.
function layerOps(words: TextWord[], toUser: Matrix): string {
  const ops = ["q", `${toUser.map((v) => v.toFixed(5)).join(" ")} cm`, "BT 3 Tr"];
  words.forEach((w, k) => {
    const [x0, y0, x1, y1] = w.box;
    // Boxes run from ascender to descender: 0.718 + 0.207 em in Helvetica.
    const size = (y1 - y0) / 0.925;
    const run = (t: string, width: number) => `${n((width / (t.length * GLYPH_EM * size)) * 100)} Tz <${utf16(t)}> Tj`;
    ops.push(`/QOcr ${n(size)} Tf 1 0 0 -1 ${n(x0)} ${n(y1 - size * 0.207)} Tm ${run(visual(w.t), x1 - x0)}`);
    // A real space that fills the gap, so words never run together and selection has no holes.
    const next = words[k + 1];
    if (w.space && next) ops.push(run(" ", Math.max(next.box[0] - x1, size * 0.1)));
  });
  ops.push("ET Q");
  return ops.join("\n");
}

// The recognised text of one document, as page content. Kept by page object, so it follows a
// page that moves, and in PDF user space, so it follows one that is turned.
export class TextLayers {
  private ops = new Map<number, string>();
  // Holds one page of text at a time, to read it with MuPDF.
  private scratch: mupdf.PDFDocument | null = null;
  constructor(
    private pageObject: (i: number) => number,
    private changed: (i: number | "all") => void,
  ) {}

  get size() {
    return this.ops.size;
  }
  has = (i: number) => this.ops.size > 0 && this.ops.has(this.pageObject(i));
  set(i: number, ops: string) {
    this.ops.set(this.pageObject(i), ops);
    this.changed(i);
  }
  delete(i: number) {
    if (this.ops.delete(this.pageObject(i))) this.changed(i);
  }
  clear() {
    this.ops.clear();
    this.changed("all");
  }
  destroy() {
    this.scratch?.destroy();
    this.scratch = null;
  }

  // The page's text together with what was recognised on it.
  read(i: number, p: mupdf.Page, options: string): mupdf.StructuredText {
    const ops = this.ops.size ? this.ops.get(this.pageObject(i)) : undefined;
    if (!ops) return p.toStructuredText(options);
    const toPage = (p as mupdf.PDFPage).getTransform();
    if (this.scratch && this.scratch.countObjects() > 2000) this.destroy(); // pages leave objects behind
    const d = (this.scratch ??= new mupdf.PDFDocument());
    const fonts = d.newDictionary();
    fonts.put("QOcr", glyphless(d));
    const box = mupdf.Rect.transform(p.getBounds(), mupdf.Matrix.invert(toPage));
    d.insertPage(-1, d.addPage(box, 0, { Font: fonts }, ops));
    const layer = d.loadPage(0) as mupdf.PDFPage;
    const list = new mupdf.DisplayList(p.getBounds());
    const dev = new mupdf.DisplayListDevice(list);
    p.runPageContents(dev, mupdf.Matrix.identity);
    layer.runPageContents(dev, mupdf.Matrix.concat(mupdf.Matrix.invert(layer.getTransform()), toPage));
    dev.close();
    const st = list.toStructuredText(options);
    dev.destroy();
    list.destroy();
    layer.destroy();
    d.deletePage(0);
    return st;
  }

  // Writes the text into a copy of the document, so other apps can search it too.
  writeTo(d: mupdf.PDFDocument) {
    for (let i = 0; i < d.countPages(); i++) {
      const ops = this.ops.get(this.pageObject(i));
      if (!ops) continue;
      const po = d.findPage(i);
      let res = po.getInheritable("Resources");
      if (!res.isDictionary()) {
        res = d.addObject({});
        po.put("Resources", res);
      } else if (!po.get("Resources").isDictionary()) {
        // Inherited from the page tree: give this page its own copy before adding to it.
        res = d.addObject(d.newDictionary());
        po.getInheritable("Resources").forEach((v, k) => res.put(k, v));
        po.put("Resources", res);
      }
      let fonts = res.get("Font");
      if (!fonts.isDictionary()) {
        fonts = d.newDictionary();
        res.put("Font", fonts);
      }
      fonts.put("QOcr", glyphless(d));
      // Wrap the old content in q … Q so its graphics state can't leak into ours.
      const old = po.get("Contents");
      const contents = d.newArray();
      contents.push(d.addStream("q\n", {}));
      if (old.isArray()) old.forEach((v) => contents.push(v));
      else if (!old.isNull()) contents.push(old);
      contents.push(d.addStream(`Q ${ops}`, {}));
      po.put("Contents", contents);
    }
  }
}

// ---------- stamps ----------

// A rounded outline with tracked capitals, sized to its text.
export function stampAppearance(spec: StampSpec) {
  const title = spec.title.toUpperCase();
  const size = 15;
  const track = 1.2;
  const subSize = 7;
  const tw = measure(title, "Helvetica-Bold") * size + track * (title.length - 1);
  const sw = spec.sub ? measure(spec.sub) * subSize : 0;
  const pad = 11;
  const w = Math.max(tw, sw) + pad * 2;
  const h = spec.sub ? 40 : 29;
  const r = 6;
  const k = r * 0.5523;
  const i = 1; // inset by half the line width
  const [x0, y0, x1, y1] = [i, i, w - i, h - i];
  const path = [
    `${n(x0 + r)} ${n(y0)} m`,
    `${n(x1 - r)} ${n(y0)} l`,
    `${n(x1 - r + k)} ${n(y0)} ${n(x1)} ${n(y0 + r - k)} ${n(x1)} ${n(y0 + r)} c`,
    `${n(x1)} ${n(y1 - r)} l`,
    `${n(x1)} ${n(y1 - r + k)} ${n(x1 - r + k)} ${n(y1)} ${n(x1 - r)} ${n(y1)} c`,
    `${n(x0 + r)} ${n(y1)} l`,
    `${n(x0 + r - k)} ${n(y1)} ${n(x0)} ${n(y1 - r + k)} ${n(x0)} ${n(y1 - r)} c`,
    `${n(x0)} ${n(y0 + r)} l`,
    `${n(x0)} ${n(y0 + r - k)} ${n(x0 + r - k)} ${n(y0)} ${n(x0 + r)} ${n(y0)} c h`,
  ].join(" ");
  const titleY = spec.sub ? h - 8 - size * 0.72 : (h - size * 0.72) / 2;
  const lines = [
    "q",
    `${rgb(spec.color)} RG ${rgb(spec.color)} rg 2 w`,
    `${path} S`,
    `BT /QB ${size} Tf ${track} Tc ${n((w - tw) / 2)} ${n(titleY)} Td ${winAnsiHex(title)} Tj ET`,
  ];
  if (spec.sub) lines.push(`BT /QR ${subSize} Tf 0 Tc ${n((w - sw) / 2)} 8 Td ${winAnsiHex(spec.sub)} Tj ET`);
  lines.push("Q");
  return { w, h, content: lines.join("\n") };
}

// ---------- the api ----------

export function markupApi(ctx: MarkupCtx) {
  const doc = () => {
    const d = ctx.pdf();
    if (!d) throw new Error("No PDF open");
    return d;
  };
  const toPdf = (i: number, fz: number[]) => mupdf.Rect.transform(fz as Rect, mupdf.Matrix.invert(ctx.pdfPage(i).getTransform()));
  const fzRect = (i: number, r: Rect): Rect => {
    const [a, b] = ctx.fromPage(i, [r[0], r[1]]);
    const [c, d] = ctx.fromPage(i, [r[2], r[3]]);
    return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
  };
  // Raw /Rect write in page space: keeps a custom appearance stream (setRect would regenerate it).
  const putRect = (i: number, a: mupdf.PDFAnnotation, r: Rect) => a.getObject().put("Rect", toPdf(i, fzRect(i, r)));

  const objNum = (a: mupdf.PDFAnnotation) => (a.getObject().isIndirect() ? a.getObject().asIndirect() : -1);
  const created = (a: mupdf.PDFAnnotation) => {
    a.getObject().put("NM", doc().newString(crypto.randomUUID()));
    a.setCreationDate(new Date());
    a.setModificationDate(new Date());
  };
  const last = (p: mupdf.PDFPage) => p.getAnnotations().length - 1;
  const annotAt = (i: number, index: number) => {
    const a = ctx.pdfPage(i).getAnnotations()[index];
    if (!a) throw new Error("Annotation not found");
    return a;
  };
  const find = (i: number, obj: number) => ctx.pdfPage(i).getAnnotations().find((a) => objNum(a) === obj);

  // Replies have no appearance: Acrobat lists them under their parent, never on the page.
  const blank = (a: mupdf.PDFAnnotation) => a.setAppearance(null, null, mupdf.Matrix.identity, [0, 0, 0, 0], {}, "");

  function applyStamp(i: number, a: mupdf.PDFAnnotation, spec: StampSpec, center: Point) {
    const d = doc();
    const { w, h, content } = stampAppearance(spec);
    a.setAppearance(null, null, mupdf.Matrix.identity, [0, 0, w, h], { Font: { QB: fontDict(d, "Helvetica-Bold"), QR: fontDict(d, "Helvetica") } }, content);
    putRect(i, a, [center[0] - w / 2, center[1] - h / 2, center[0] + w / 2, center[1] + h / 2]);
  }

  // Wrap text box contents to its width and fit the height, like Preview.
  function fitTextBox(i: number, a: mupdf.PDFAnnotation) {
    const { size } = a.getDefaultAppearance();
    const [x0, y0, x1] = a.getRect();
    const width = Math.max(20, x1 - x0 - 4);
    let lines = 0;
    for (const para of a.getContents().split("\n")) {
      let cur = 0;
      lines++;
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const ww = measure(word + " ") * size;
        if (cur > 0 && cur + ww > width) {
          lines++;
          cur = 0;
        }
        cur += ww;
      }
    }
    a.setRect([x0, y0, x1, y0 + Math.max(1, lines) * size * 1.18 + 6]);
    void i;
  }

  function meta(i: number, a: mupdf.PDFAnnotation, index: number): Comment {
    const o = a.getObject();
    const irt = o.get("IRT");
    const state = o.get("State");
    const kind = a.getType();
    return {
      ...ctx.annotInfo(i, a, index),
      obj: objNum(a),
      irt: irt.isIndirect() ? irt.asIndirect() : undefined,
      state: state.isString() ? state.asString() : undefined,
      width: kind === "Square" || kind === "Circle" || kind === "Line" || kind === "Ink" ? safe(() => a.getBorderWidth(), 1) : undefined,
      fontSize: kind === "FreeText" ? safe(() => a.getDefaultAppearance().size, 12) : undefined,
      created: safe(() => dated(a.getCreationDate()), undefined),
    };
  }

  // Words with boxes, in reading order as MuPDF extracts them.
  function wordsOf(st: mupdf.StructuredText, origin: Point): Word[] {
    const out: Word[] = [];
    let t = "";
    let box: Rect | null = null;
    const flush = () => {
      if (t && box) out.push({ t, box: [box[0] - origin[0], box[1] - origin[1], box[2] - origin[0], box[3] - origin[1]] });
      t = "";
      box = null;
    };
    st.walk({
      onChar(c, _o, _f, _s, q) {
        if (/\s/.test(c)) return flush();
        t += c;
        const xs = [q[0], q[2], q[4], q[6]];
        const ys = [q[1], q[3], q[5], q[7]];
        const b: Rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        box = box ? [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])] : b;
      },
      endLine: flush,
    });
    flush();
    st.destroy();
    return out;
  }

  // The boxes of the lines of the page's own text, without what was recognised.
  const lineBoxes = (i: number): Rect[] => {
    const out: Rect[] = [];
    let text = "";
    let box: number[] = [];
    const st = ctx.pdfPage(i).toStructuredText("preserve-whitespace");
    st.walk({
      beginLine: (b) => void ([text, box] = ["", b]),
      onChar: (c) => void (text += c),
      endLine: () => void (text.trim() && out.push(ctx.rectToPage(i, box))),
    });
    st.destroy();
    return out;
  };

  // The page turned clockwise by `turn` degrees, in grey, without annotations.
  const greyImage = (i: number, scale: number, turn: number) => {
    const p = ctx.pdfPage(i);
    const [x0, y0, x1, y1] = p.getBounds();
    const [w, h] = [(x1 - x0) * scale, (y1 - y0) * scale];
    const spin: Record<number, Matrix> = { 0: [1, 0, 0, 1, 0, 0], 90: [0, 1, -1, 0, h, 0], 180: [-1, 0, 0, -1, w, h], 270: [0, -1, 1, 0, 0, w] };
    const m = mupdf.Matrix.concat([scale, 0, 0, scale, -x0 * scale, -y0 * scale], spin[turn]);
    const [pw, ph] = (turn % 180 ? [h, w] : [w, h]).map(Math.ceil);
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, pw, ph], false);
    pix.clear(255);
    const dev = new mupdf.DrawDevice(mupdf.Matrix.identity, pix);
    p.runPageContents(dev, m);
    dev.close();
    dev.destroy();
    const pixels = pix.getPixels().slice();
    pix.destroy();
    return { pixels, width: pw, height: ph };
  };

  const isScan = (i: number): boolean => {
    const typed = lineBoxes(i);
    const b = ctx.pdfPage(i).getBounds();
    const [w, h] = [b[2] - b[0], b[3] - b[1]];
    // A header, a footer and a stamp are a few percent of a page; a paragraph is already more.
    if (typed.reduce((sum, r) => sum + r[3] - r[1], 0) > h * 0.08) return false;
    let picture = 0;
    const st = ctx.pdfPage(i).toStructuredText("preserve-images");
    st.walk({ onImageBlock: (r) => void (picture += (Math.min(r[2], b[2]) - Math.max(r[0], b[0])) * (Math.min(r[3], b[3]) - Math.max(r[1], b[1]))) });
    st.destroy();
    if (typed.length) return picture > w * h * 0.5;
    // No text and no picture: letters drawn as shapes, or a blank page.
    return picture > 0 || greyImage(i, 0.25, 0).pixels.some((v) => v < 160);
  };

  function linesOf(i: number): PageLines {
    const p = ctx.pdfPage(i);
    const [ox, oy, x1, y1] = p.getBounds();
    const [w, h] = [x1 - ox, y1 - oy];
    const found: { line: TextLine; dir: Point }[] = [];
    let dir: Point = [1, 0];
    let text = "";
    let top = 0;
    let heavy = 0;
    let sizes = new Map<number, number>();
    let ends = [0, 0, 0];
    const st = ctx.readText(i);
    st.walk({
      beginLine(box, _mode, d) {
        [dir, text, top, heavy, sizes] = [d, "", box[1] - oy, 0, new Map()];
      },
      onChar(c, at, f, size, q) {
        if (/\s/.test(c)) return void (text += " ");
        const along = (x: number, y: number) => (x - ox) * dir[0] + (y - oy) * dir[1];
        if (!text.trim()) ends = [along(q[4], q[5]), 0, (at[1] - oy) * dir[0] - (at[0] - ox) * dir[1]];
        ends[1] = along(q[6], q[7]);
        text += c;
        sizes.set(size, (sizes.get(size) ?? 0) + 1);
        if (BOLD.test(f.getName()) || f.isBold()) heavy++;
      },
      endLine() {
        const t = text.replace(/\s+/g, " ").trim();
        if (!t) return;
        const [size] = [...sizes].reduce((a, b) => (b[1] > a[1] ? b : a));
        const chars = t.replace(/ /g, "").length;
        found.push({ dir, line: { t, x0: ends[0], x1: ends[1], y: ends[2], size, bold: heavy > chars * 0.8, top } });
      },
    });
    st.destroy();
    // Keep the lines that run the page's main way; a stamp up the margin is not content.
    const ways = new Map<string, number>();
    const way = (d: Point) => d.map((v) => Math.round(v * 5)).join();
    for (const f of found) ways.set(way(f.dir), (ways.get(way(f.dir)) ?? 0) + f.line.t.length);
    const main = [...ways].reduce((a, b) => (b[1] > a[1] ? b : a), ["5,0", 0])[0];
    const lines = found.filter((f) => way(f.dir) === main).map((f) => f.line);
    // Turned pages measure from another corner: move the origin back to the top left.
    const [dx, dy] = main.split(",").map(Number);
    const [mx, my] = [dx < 0 ? w : dy < 0 ? h : 0, dx < 0 ? h : dy > 0 && dx === 0 ? w : 0];
    if (mx || my) for (const l of lines) [l.x0, l.x1, l.y] = [l.x0 + mx, l.x1 + mx, l.y + my];
    return dx === 0 ? { width: h, height: w, lines } : { width: w, height: h, lines };
  }

  return {
    async addShape(i: number, kind: ShapeKind, a: Point, b: Point, color: RGB, width: number, author: string): Promise<number> {
      return ctx.edit(`Add ${kind === "Square" ? "rectangle" : kind === "Circle" ? "ellipse" : kind.toLowerCase()}`, () => {
        const p = ctx.pdfPage(i);
        const an = p.createAnnotation(kind === "Arrow" ? "Line" : kind);
        if (kind === "Line" || kind === "Arrow") {
          an.setLine(ctx.fromPage(i, a), ctx.fromPage(i, b));
          if (kind === "Arrow") {
            an.setLineEndingStyles("None", "OpenArrow");
            an.setIntent("LineArrow");
          }
        } else {
          an.setRect(fzRect(i, [a[0], a[1], b[0], b[1]]));
        }
        an.setColor(color);
        an.setBorderWidth(width);
        if (author) an.setAuthor(author);
        created(an);
        an.update();
        p.update();
        return last(p);
      });
    },

    async addTextBox(i: number, at: Point, text: string, size: number, color: RGB, author: string): Promise<number> {
      return ctx.edit("Add text box", () => {
        const p = ctx.pdfPage(i);
        const an = p.createAnnotation("FreeText");
        const [x, y] = ctx.fromPage(i, at);
        an.setRect([x, y, x + Math.max(120, measure(text) * size + 12), y + size * 1.4]);
        an.setDefaultAppearance("Helv", size, color);
        an.setContents(text);
        an.setBorderWidth(0);
        if (author) an.setAuthor(author);
        created(an);
        fitTextBox(i, an);
        an.update();
        p.update();
        return last(p);
      });
    },

    async addStamp(i: number, center: Point, spec: StampSpec, author: string): Promise<number> {
      return ctx.edit("Add stamp", () => {
        const p = ctx.pdfPage(i);
        const an = p.createAnnotation("Stamp");
        an.setIcon(spec.name);
        an.setColor(spec.color);
        if (author) an.setAuthor(author);
        an.setContents(spec.sub ? `${spec.title} ${spec.sub}` : spec.title);
        created(an);
        an.update();
        applyStamp(i, an, spec, center);
        p.update();
        return last(p);
      });
    },

    // Moves by (dx, dy) in page space; each kind keeps its own geometry.
    async moveAnnot(i: number, index: number, dx: number, dy: number): Promise<void> {
      ctx.edit("Move annotation", () => {
        const a = annotAt(i, index);
        const kind = a.getType();
        if (kind === "Stamp") {
          const r = ctx.rectToPage(i, a.getBounds());
          putRect(i, a, [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]);
          return ctx.pdfPage(i).update(); // update() would redraw MuPDF's own stamp
        } else if (a.hasLine()) {
          const [p, q] = a.getLine();
          a.setLine([p[0] + dx, p[1] + dy], [q[0] + dx, q[1] + dy]);
        } else if (a.hasInkList()) {
          a.setInkList(a.getInkList().map((s) => s.map(([x, y]) => [x + dx, y + dy] as Point)));
        } else if (a.hasQuadPoints()) {
          a.setQuadPoints(a.getQuadPoints().map((q) => q.map((v, k) => v + (k % 2 ? dy : dx)) as mupdf.Quad));
        } else if (a.hasRect()) {
          const [x0, y0, x1, y1] = a.getRect();
          a.setRect([x0 + dx, y0 + dy, x1 + dx, y1 + dy]);
        }
        a.setModificationDate(new Date());
        a.update();
        ctx.pdfPage(i).update();
      });
    },

    // New bounds for rectangle-based kinds (shapes, text boxes, stamps).
    async resizeAnnot(i: number, index: number, rect: Rect): Promise<void> {
      ctx.edit("Resize annotation", () => {
        const a = annotAt(i, index);
        if (a.getType() === "Stamp") putRect(i, a, rect);
        else {
          a.setRect(fzRect(i, rect));
          if (a.getType() === "FreeText") fitTextBox(i, a);
          a.update();
        }
        ctx.pdfPage(i).update();
      });
    },

    async styleAnnot(i: number, index: number, s: { color?: RGB; width?: number; fontSize?: number; contents?: string }): Promise<void> {
      ctx.edit("Edit annotation", () => {
        const a = annotAt(i, index);
        if (a.getType() === "FreeText") {
          const da = a.getDefaultAppearance();
          if (s.color || s.fontSize) a.setDefaultAppearance(da.font || "Helv", s.fontSize ?? da.size, s.color ?? (da.color as RGB));
          if (s.contents !== undefined) a.setContents(s.contents);
          fitTextBox(i, a);
        } else {
          if (s.color) a.setColor(s.color);
          if (s.contents !== undefined) a.setContents(s.contents);
        }
        if (s.width !== undefined) a.setBorderWidth(s.width);
        a.setModificationDate(new Date());
        a.update();
        ctx.pdfPage(i).update();
      });
    },

    // Every annotation with thread fields, for the comments panel.
    async comments(): Promise<Comment[]> {
      const d = ctx.pdf();
      if (!d) return [];
      const out: Comment[] = [];
      for (let i = 0; i < ctx.pageCount(); i++) {
        ctx.pdfPage(i).getAnnotations().forEach((a, k) => {
          const c = meta(i, a, k);
          if (c.kind !== "Other") out.push(c);
        });
      }
      return out;
    },

    async pageComments(i: number): Promise<Comment[]> {
      if (!ctx.pdf()) return [];
      return ctx.pdfPage(i).getAnnotations().map((a, k) => meta(i, a, k)).filter((c) => c.kind !== "Other");
    },

    // A reply: a Text annotation with /IRT, as Acrobat writes them.
    async reply(i: number, index: number, text: string, author: string): Promise<void> {
      ctx.edit("Reply", () => {
        const p = ctx.pdfPage(i);
        const parent = annotAt(i, index);
        const r = p.createAnnotation("Text");
        const [x0, y0] = parent.getBounds();
        r.setRect([x0, y0, x0 + 20, y0 + 20]);
        r.setContents(text);
        if (author) r.setAuthor(author);
        r.getObject().put("IRT", parent.getObject());
        r.getObject().put("RT", doc().newName("R"));
        r.setFlags(PRINT | NO_ZOOM | NO_ROTATE);
        created(r);
        r.update();
        blank(r);
        p.update();
      });
    },

    // Review status, Acrobat style: a hidden reply carrying /State and /StateModel.
    async setStatus(i: number, index: number, state: ReviewState, author: string): Promise<void> {
      ctx.edit("Set status", () => {
        const p = ctx.pdfPage(i);
        const parent = annotAt(i, index);
        const r = p.createAnnotation("Text");
        const [x0, y0] = parent.getBounds();
        r.setRect([x0, y0, x0 + 20, y0 + 20]);
        r.setContents(`${state} set by ${author || "Unknown"}`);
        if (author) r.setAuthor(author);
        const o = r.getObject();
        o.put("IRT", parent.getObject());
        o.put("State", doc().newString(state));
        o.put("StateModel", doc().newString("Review"));
        r.setFlags(HIDDEN | PRINT | NO_ZOOM | NO_ROTATE);
        created(r);
        r.update();
        blank(r);
        p.update();
      });
    },

    async editReply(i: number, obj: number, text: string): Promise<void> {
      ctx.edit("Edit reply", () => {
        const r = find(i, obj);
        if (!r) throw new Error("Reply not found");
        r.setContents(text);
        r.setModificationDate(new Date());
        r.update();
        blank(r);
        ctx.pdfPage(i).update();
      });
    },

    // Deletes an annotation and its whole reply chain.
    async deleteThread(i: number, index: number): Promise<void> {
      ctx.edit("Delete comment", () => {
        const p = ctx.pdfPage(i);
        const doomed = new Set([objNum(annotAt(i, index))]);
        // Replies can reply to replies; sweep until nothing new joins.
        for (let grew = true; grew; ) {
          grew = false;
          for (const a of p.getAnnotations()) {
            const irt = a.getObject().get("IRT");
            if (irt.isIndirect() && doomed.has(irt.asIndirect()) && !doomed.has(objNum(a))) {
              doomed.add(objNum(a));
              grew = true;
            }
          }
        }
        for (const a of [...p.getAnnotations()]) if (doomed.has(objNum(a))) p.deleteAnnotation(a);
        p.update();
      });
    },

    async deleteReply(i: number, obj: number): Promise<void> {
      ctx.edit("Delete reply", () => {
        const p = ctx.pdfPage(i);
        const r = find(i, obj);
        if (r) p.deleteAnnotation(r);
        p.update();
      });
    },

    // ---------- XFDF bridge (XML lives in src/markup/xfdf.ts) ----------

    async exportAnnots(): Promise<XAnnot[]> {
      const d = ctx.pdf();
      if (!d) return [];
      const out: XAnnot[] = [];
      const names = new Map<number, string>();
      const nameOf = (o: mupdf.PDFObject) => {
        const nm = o.get("NM");
        return nm.isString() && nm.asString() ? nm.asString() : `quire-${o.asIndirect()}`;
      };
      const nums = (o: mupdf.PDFObject) => {
        const v: number[] = [];
        for (let k = 0; o.isArray() && k < o.length; k++) v.push(o.get(k).asNumber());
        return v.length ? v : undefined;
      };
      const str = (o: mupdf.PDFObject) => (o.isString() ? o.asString() : undefined);
      const name = (o: mupdf.PDFObject) => (o.isName() ? o.asName() : undefined);
      for (let i = 0; i < ctx.pageCount(); i++) {
        for (const a of ctx.pdfPage(i).getAnnotations()) {
          const o = a.getObject();
          const type = name(o.get("Subtype"));
          if (!type || !XFDF_TYPES.has(type)) continue;
          names.set(o.asIndirect(), nameOf(o));
          const irt = o.get("IRT");
          const ink = o.get("InkList");
          const bs = o.get("BS", "W");
          const border = o.get("Border");
          const le = o.get("LE");
          out.push({
            type,
            page: i,
            name: nameOf(o),
            rect: nums(o.get("Rect")) ?? [0, 0, 0, 0],
            color: nums(o.get("C")),
            interior: nums(o.get("IC")),
            opacity: o.get("CA").isNumber() ? o.get("CA").asNumber() : undefined,
            width: bs.isNumber() ? bs.asNumber() : border.isArray() && border.length > 2 ? border.get(2).asNumber() : undefined,
            title: str(o.get("T")),
            subject: str(o.get("Subj")),
            contents: str(o.get("Contents")),
            created: str(o.get("CreationDate")),
            modified: str(o.get("M")),
            flags: o.get("F").isNumber() ? o.get("F").asNumber() : undefined,
            irt: irt.isIndirect() ? (names.get(irt.asIndirect()) ?? nameOf(irt)) : undefined,
            replyType: name(o.get("RT")),
            state: str(o.get("State")),
            stateModel: str(o.get("StateModel")),
            icon: name(o.get("Name")),
            quads: nums(o.get("QuadPoints")),
            ink: ink.isArray() ? Array.from({ length: ink.length }, (_, k) => nums(ink.get(k)) ?? []) : undefined,
            line: nums(o.get("L")),
            head: le.isArray() ? name(le.get(0)) : undefined,
            tail: le.isArray() ? name(le.get(1)) : undefined,
            da: str(o.get("DA")),
            justification: o.get("Q").isNumber() ? o.get("Q").asNumber() : undefined,
            intent: name(o.get("IT")),
          });
        }
      }
      return out;
    },

    // Adds annotations from XFDF records, skipping names the document already has.
    // `stamps` maps a stamp /Name to the appearance Quire draws for it.
    async importAnnots(list: XAnnot[], stamps: Record<string, StampSpec>): Promise<{ added: number; skipped: number; pages: number[] }> {
      const d = doc();
      return ctx.edit("Import comments", () => {
        const byName = new Map<string, mupdf.PDFObject>();
        for (let i = 0; i < ctx.pageCount(); i++)
          for (const a of ctx.pdfPage(i).getAnnotations()) {
            const nm = a.getObject().get("NM");
            if (nm.isString()) byName.set(nm.asString(), a.getObject());
          }
        let added = 0;
        let skipped = 0;
        const pages = new Set<number>();
        const made: [XAnnot, mupdf.PDFAnnotation][] = [];
        for (const x of list) {
          if (x.page < 0 || x.page >= ctx.pageCount() || !XFDF_TYPES.has(x.type) || (x.name && byName.has(x.name))) {
            skipped++;
            continue;
          }
          const p = ctx.pdfPage(x.page);
          const a = p.createAnnotation(x.type as mupdf.PDFAnnotationType);
          const o = a.getObject();
          const put = (k: string, v: unknown) => v !== undefined && o.put(k, v);
          const s = (v?: string) => (v === undefined ? undefined : d.newString(v));
          const nm = (v?: string) => (v === undefined ? undefined : d.newName(v));
          put("Rect", x.rect);
          put("C", x.color);
          put("IC", x.interior);
          put("CA", x.opacity);
          if (x.width !== undefined) o.put("BS", { W: x.width, S: d.newName("S") });
          put("T", s(x.title));
          put("Subj", s(x.subject));
          put("Contents", s(x.contents));
          put("CreationDate", s(x.created));
          put("M", s(x.modified));
          put("F", x.flags);
          put("NM", s(x.name || crypto.randomUUID()));
          put("RT", nm(x.replyType));
          put("State", s(x.state));
          put("StateModel", s(x.stateModel));
          put("Name", nm(x.icon));
          put("QuadPoints", x.quads);
          put("InkList", x.ink);
          put("L", x.line);
          if (x.head || x.tail) o.put("LE", [d.newName(x.head ?? "None"), d.newName(x.tail ?? "None")]);
          put("DA", s(x.da));
          put("Q", x.justification);
          put("IT", nm(x.intent));
          if (x.name) byName.set(x.name, o);
          made.push([x, a]);
          pages.add(x.page);
          added++;
        }
        // Second pass: replies point at annotations that may have come later in the file.
        for (const [x, a] of made) {
          const parent = x.irt ? byName.get(x.irt) : undefined;
          if (parent) a.getObject().put("IRT", parent);
          a.update();
          if (parent && x.type === "Text") blank(a);
          if (x.type !== "Stamp") continue;
          // MuPDF reshapes stamps on update(): restore the file's rect, then Quire's look if the name is known.
          a.getObject().put("Rect", x.rect);
          let spec = x.icon ? stamps[x.icon] : undefined;
          // Dynamic stamps carry their date line in the contents ("Reviewed 20 Dec 2026 by Ada").
          if (spec && x.contents?.startsWith(spec.title + " ")) spec = { ...spec, sub: x.contents.slice(spec.title.length + 1) };
          if (spec) {
            const [x0, y0, x1, y1] = ctx.rectToPage(x.page, a.getBounds());
            applyStamp(x.page, a, spec, [(x0 + x1) / 2, (y0 + y1) / 2]);
          }
        }
        for (const i of pages) ctx.pdfPage(i).update();
        return { added, skipped, pages: [...pages] };
      });
    },

    // ---------- OCR text layer ----------

    // Which of these pages are pictures of text. A page counts when it has no text at all, or when a
    // picture fills it and only a little text (a typed header, a page number, a stamp) lies on top.
    async scannedPages(from: number, count: number): Promise<number[]> {
      const out: number[] = [];
      for (let i = from; i < Math.min(from + count, ctx.pageCount()); i++) if (!ctx.layers.has(i) && isScan(i)) out.push(i);
      return out;
    },

    async ocrImage(i: number, scale: number, turn: number): Promise<PagePicture> {
      const { pixels, width, height } = greyImage(i, scale, turn);
      const leaders = eraseLeaders(pixels, width, height, scale);
      // As a PGM file: a short header, then the pixels.
      const head = new TextEncoder().encode(`P5 ${width} ${height} 255\n`);
      const out = new Uint8Array(head.length + pixels.length);
      out.set(head);
      out.set(pixels, head.length);
      return { file: out, leaders };
    },

    // Keeps recognised words beside the document: search, selection and copy see them, but the
    // file, its undo history and its signatures don't change. `save` can write them in.
    // `matrix` maps the words' space to the page: words on a crooked or sideways scan are
    // measured upright. No words is an answer too: the page won't count as unread again.
    async addTextLayer(i: number, words: TextWord[], matrix: Matrix = [1, 0, 0, 1, 0, 0]): Promise<number> {
      const typed = lineBoxes(i);
      const usable = words.filter((w) => {
        if (!w.t.trim() || w.box[2] <= w.box[0] || w.box[3] <= w.box[1]) return false;
        // Text that is already there (a typed header) stays as it is.
        const [x, y] = [(w.box[0] + w.box[2]) / 2, (w.box[1] + w.box[3]) / 2];
        const [px, py] = [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]];
        return !typed.some((r) => px >= r[0] && px <= r[2] && py >= r[1] && py <= r[3]);
      });
      // Upright space → page space → PDF user space.
      const p = ctx.pdfPage(i);
      const [ox, oy] = ctx.fromPage(i, [0, 0]);
      const user = mupdf.Matrix.concat(mupdf.Matrix.translate(ox, oy), mupdf.Matrix.invert(p.getTransform()));
      ctx.layers.set(i, usable.length ? layerOps(usable, mupdf.Matrix.concat(matrix, user)) : "");
      return usable.length;
    },

    // Forgets all recognised text, to read again in another language.
    async clearTextLayers(): Promise<void> {
      ctx.layers.clear();
    },

    // ---------- words (compare, read aloud) ----------

    async pageWords(i: number): Promise<Word[]> {
      return wordsOf(ctx.readText(i), ctx.fromPage(i, [0, 0]));
    },

    async docWords(): Promise<Word[][]> {
      return Array.from({ length: ctx.pageCount() }, (_, i) => wordsOf(ctx.readText(i), ctx.fromPage(i, [0, 0])));
    },

    // Lines with their size and weight, for contents detection (src/contents/).
    async textLines(from: number, count: number): Promise<PageLines[]> {
      const n = Math.max(0, Math.min(count, ctx.pageCount() - from));
      return Array.from({ length: n }, (_, k) => linesOf(from + k));
    },

    // Words of another file, opened just for this and freed afterwards.
    async otherWords(buffer: ArrayBuffer): Promise<Word[][]> {
      const other = mupdf.Document.openDocument(buffer, "application/pdf");
      try {
        if (other.needsPassword()) throw new Error("That PDF is password-protected");
        const pages: Word[][] = [];
        for (let i = 0; i < other.countPages(); i++) {
          const p = other.loadPage(i);
          const [x0, y0] = p.getBounds();
          pages.push(wordsOf(p.toStructuredText("preserve-whitespace"), [x0, y0]));
          p.destroy();
        }
        return pages;
      } finally {
        other.destroy();
      }
    },
  };
}

const XFDF_TYPES = new Set(["Text", "FreeText", "Line", "Square", "Circle", "Highlight", "Underline", "Squiggly", "StrikeOut", "Ink", "Stamp"]);

// MuPDF gives a moment before 1970 when a mark carries no date.
export const dated = (d: Date) => (d.getTime() > 0 ? d.getTime() : undefined);

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
