/// <reference lib="webworker" />
// The MuPDF engine runs here, off the main thread. Every exported method of
// `api` is callable from the UI through client.ts.

import * as mupdf from "mupdf";
import type {
  AnnotInfo,
  AnnotKind,
  DocInfo,
  LinkInfo,
  OpenResult,
  OutlineNode,
  Point,
  Quad,
  Rect,
  RGB,
  SearchHit,
  SignatureReport,
  CertInfo,
  SignSpec,
  VerifyOptions,
  WidgetInfo,
  WidgetKind,
  WorkerRequest,
  WorkerResponse,
} from "./types";
import type { DssData, RawSignature } from "./signatures";
import { combinePdfs, organizeApi, type OrganizeCtx } from "../organize/engine";
import { picturesToPdf, toolsApi } from "../tools/engine";
import { dated, markupApi, TextLayers } from "./markup";
import { rebase } from "./rebase";

// The ACTIVE document. Each open tab has a slot; `activate` swaps these
// variables, so every api method works on whichever tab the UI shows.
let doc: mupdf.Document | null = null;
let pdf: mupdf.PDFDocument | null = null;
let bytes: Uint8Array = new Uint8Array();
let pageCount = 0;
let savedAt = 0; // journal position the user last saved at; -1 when no position matches a saved file
let password: string | null = null; // what opened the file, so copies of it can be opened too

interface Slot {
  doc: mupdf.Document | null;
  pdf: mupdf.PDFDocument | null;
  bytes: Uint8Array;
  pageCount: number;
  layers: TextLayers;
  savedAt: number;
  password: string | null;
}
const slots = new Map<number, Slot>();
let active = 0;

// Write the module variables back into the active slot (methods may reassign them).
function stash() {
  if (slots.has(active)) slots.set(active, { doc, pdf, bytes, pageCount, layers, savedAt, password });
}

// Make `id` the active document. Inactive slots keep only the document and its
// bytes: page and text caches belong to the active one.
function switchTo(id: number) {
  if (id === active) return;
  stash();
  dropCaches();
  active = id;
  const s = slots.get(id);
  doc = s?.doc ?? null;
  pdf = s?.pdf ?? null;
  bytes = s?.bytes ?? new Uint8Array();
  pageCount = s?.pageCount ?? 0;
  layers = s?.layers ?? newLayers();
  savedAt = s?.savedAt ?? 0;
  password = s?.password ?? null;
}

// Run `fn` with `id` active, then return to the previously active document.
function within<T>(id: number, fn: () => T): T {
  const prev = active;
  switchTo(id);
  try {
    return fn();
  } finally {
    switchTo(prev);
  }
}

// Small LRU caches: loaded pages and their structured text.
const pages = new Map<number, mupdf.Page>();
const texts = new Map<number, mupdf.StructuredText>();
const CACHE = 24;

function touch<T extends { destroy(): void }>(map: Map<number, T>, key: number, make: () => T): T {
  let v = map.get(key);
  if (v) {
    map.delete(key);
  } else {
    v = make();
    if (map.size >= CACHE) {
      const [oldKey, old] = map.entries().next().value as [number, T];
      map.delete(oldKey);
      old.destroy();
    }
  }
  map.set(key, v);
  return v;
}

const page = (i: number) => touch(pages, i, () => doc!.loadPage(i));
const pdfPage = (i: number) => page(i) as mupdf.PDFPage;
const readText = (i: number) => layers.read(i, page(i), "preserve-whitespace");
const stext = (i: number) => touch(texts, i, () => readText(i));

// Text recognised on scanned pages (src/ocr/), kept beside the active document.
const newLayers = () =>
  new TextLayers(
    (i) => pdf!.findPage(i).asIndirect(),
    (i) => (i === "all" ? dropCaches() : invalidate(i)),
  );
let layers = newLayers();

function dropCaches() {
  for (const t of texts.values()) t.destroy();
  for (const p of pages.values()) p.destroy();
  texts.clear();
  pages.clear();
}

function invalidate(i: number) {
  texts.get(i)?.destroy();
  texts.delete(i);
}

// Page geometry: shift so the page's top-left is (0,0).
function origin(i: number): Point {
  const [x0, y0] = page(i).getBounds();
  return [x0, y0];
}
const fromPage = (i: number, [x, y]: Point): Point => {
  const [ox, oy] = origin(i);
  return [x + ox, y + oy];
};
const rectToPage = (i: number, r: number[]): Rect => {
  const [ox, oy] = origin(i);
  return [r[0] - ox, r[1] - oy, r[2] - ox, r[3] - oy];
};
const quadToPage = (i: number, q: number[]): Quad => {
  const [ox, oy] = origin(i);
  return q.map((v, k) => v - (k % 2 ? oy : ox)) as Quad;
};
const quadFromPage = (i: number, q: Quad): Quad => {
  const [ox, oy] = origin(i);
  return q.map((v, k) => v + (k % 2 ? oy : ox)) as Quad;
};

function readOutline(items: ReturnType<mupdf.Document["loadOutline"]>): OutlineNode[] {
  return (items ?? []).map((it) => {
    const dest = it.uri ? safe(() => doc!.resolveLinkDestination(it.uri!), null) : null;
    return {
      title: it.title ?? "Untitled",
      page: dest?.page ?? it.page ?? -1,
      y: dest && dest.y > 0 ? dest.y : undefined, // NaN when the bookmark names only a page
      children: readOutline(it.down ?? null),
    };
  });
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

function describe(): DocInfo {
  const d = doc!;
  const meta: Record<string, string> = {};
  for (const [key, label] of [
    ["format", "Format"],
    ["encryption", "Encryption"],
    ["info:Title", "Title"],
    ["info:Author", "Author"],
    ["info:Subject", "Subject"],
    ["info:Keywords", "Keywords"],
    ["info:Creator", "Creator"],
    ["info:Producer", "Producer"],
    ["info:CreationDate", "Created"],
    ["info:ModDate", "Modified"],
  ] as const) {
    const v = safe(() => d.getMetaData(key), undefined);
    if (v) meta[label] = v;
  }
  meta["File size"] = String(bytes.length);

  const permissions: Record<string, boolean> = {};
  for (const p of ["print", "copy", "edit", "annotate", "form"] as const) permissions[p] = d.hasPermission(p);

  const info: DocInfo["pages"] = [];
  for (let i = 0; i < pageCount; i++) {
    // Loading every page is cheap in MuPDF; it parses no content streams.
    const p = d.loadPage(i);
    const [x0, y0, x1, y1] = p.getBounds();
    info.push({ width: x1 - x0, height: y1 - y0, label: safe(() => p.getLabel(), "") || String(i + 1) });
    p.destroy();
  }

  return {
    pageCount,
    pages: info,
    outline: safe(() => readOutline(d.loadOutline()), []),
    meta,
    permissions,
    hasSignatureFields: collectSignatureFields().length > 0,
    versions: pdf ? safe(() => pdf!.countVersions(), 1) : 1,
  };
}

// ---------- signatures ----------

function collectSignatureFields(): mupdf.PDFObject[] {
  if (!pdf) return [];
  const out: mupdf.PDFObject[] = [];
  const fields = pdf.getTrailer().get("Root", "AcroForm", "Fields");
  const walk = (arr: mupdf.PDFObject, inheritedFT: string | null, depth: number) => {
    if (!arr.isArray() || depth > 12) return;
    for (let i = 0; i < arr.length; i++) {
      const f = arr.get(i);
      const ftObj = f.get("FT");
      const ft = ftObj.isName() ? ftObj.asName() : inheritedFT;
      const kids = f.get("Kids");
      if (ft === "Sig") out.push(f);
      else if (kids.isArray()) walk(kids, ft, depth + 1);
    }
  };
  walk(fields, null, 0);
  return out;
}

function fieldName(f: mupdf.PDFObject): string {
  const parts: string[] = [];
  let cur = f;
  for (let i = 0; i < 12 && !cur.isNull(); i++) {
    const t = cur.get("T");
    if (t.isString()) parts.unshift(t.asString());
    cur = cur.get("Parent");
  }
  return parts.join(".") || "Signature";
}

function pageIndexOf(ref: mupdf.PDFObject): number | null {
  if (!pdf || !ref.isIndirect()) return null;
  const num = ref.asIndirect();
  for (let i = 0; i < pageCount; i++) if (pdf.findPage(i).asIndirect() === num) return i;
  return null;
}

function readRawSignatures(): RawSignature[] {
  const raws: RawSignature[] = [];
  for (const f of collectSignatureFields()) {
    const v = f.get("V");
    if (!v.isDictionary()) continue; // unsigned field
    const widget = f.get("Rect").isArray() ? f : f.get("Kids").get(0);
    const pageIdx = pageIndexOf(widget.get("P"));
    let rect: Rect | null = null;
    const r = widget.get("Rect");
    if (pageIdx !== null && r.isArray()) {
      // Widget rects are in PDF user space; map them into MuPDF page space.
      const m = pdfPage(pageIdx).getTransform();
      const ra = mupdf.Rect.transform([r.get(0).asNumber(), r.get(1).asNumber(), r.get(2).asNumber(), r.get(3).asNumber()], m);
      rect = rectToPage(pageIdx, ra);
      if (rect[2] - rect[0] < 1 || rect[3] - rect[1] < 1) rect = null; // invisible signature
    }
    const str = (k: string) => {
      const o = v.get(k);
      return o.isString() ? o.asString() : undefined;
    };
    const br = v.get("ByteRange");
    const byteRange: number[] = [];
    for (let i = 0; i < br.length; i++) byteRange.push(br.get(i).asNumber());

    let certified: RawSignature["certified"];
    const refs = v.get("Reference");
    for (let i = 0; refs.isArray() && i < refs.length; i++) {
      const ref = refs.get(i);
      if (ref.get("TransformMethod").isName() && ref.get("TransformMethod").asName() === "DocMDP") {
        const p = ref.get("TransformParams", "P");
        const level = p.isNumber() ? p.asNumber() : 2;
        certified = level === 1 ? "no-changes" : level === 3 ? "annotate" : "form-fill";
      }
    }
    const sub = v.get("SubFilter");
    raws.push({
      field: fieldName(f),
      page: pageIdx,
      rect,
      byteRange,
      contents: v.get("Contents").asByteString(),
      subFilter: sub.isName() ? sub.asName() : "",
      name: str("Name"),
      reason: str("Reason"),
      location: str("Location"),
      contact: str("ContactInfo"),
      m: str("M"),
      certified,
    });
  }
  return raws;
}

// The document security store (PAdES LTV): certificates, OCSP responses and CRLs.
function readDss(): DssData {
  const out: DssData = { certs: [], ocsps: [], crls: [] };
  const dss = pdf?.getTrailer().get("Root", "DSS");
  if (!dss?.isDictionary()) return out;
  for (const [key, list] of [["Certs", out.certs], ["OCSPs", out.ocsps], ["CRLs", out.crls]] as const) {
    const arr = dss.get(key);
    for (let i = 0; arr.isArray() && i < arr.length; i++) {
      const st = arr.get(i);
      if (st.isStream()) list.push(safe(() => st.readStream().asUint8Array().slice(), new Uint8Array()));
    }
  }
  return out;
}

// ---------- annotations & widgets ----------

const KINDS = new Set<AnnotKind>([
  "Highlight", "Underline", "StrikeOut", "Squiggly", "Text", "Ink", "FreeText", "Redact", "Square", "Circle", "Line", "Stamp",
]);

function toRGB(c: mupdf.AnnotColor): RGB | null {
  if (c.length === 3) return [c[0], c[1], c[2]];
  if (c.length === 1) return [c[0], c[0], c[0]];
  if (c.length === 4) return [(1 - c[0]) * (1 - c[3]), (1 - c[1]) * (1 - c[3]), (1 - c[2]) * (1 - c[3])];
  return null;
}

function annotInfo(i: number, a: mupdf.PDFAnnotation, index: number): AnnotInfo {
  const t = a.getType() as AnnotKind;
  return {
    index,
    page: i,
    kind: KINDS.has(t) ? t : "Other",
    rect: rectToPage(i, a.getBounds()),
    contents: safe(() => a.getContents(), ""),
    author: safe(() => (a.hasAuthor() ? a.getAuthor() : ""), ""),
    color: safe(() => toRGB(a.getColor()), null),
    modified: safe(() => dated(a.getModificationDate()), undefined),
    // Replies and hidden state markers are listed under their parent, never drawn.
    hidden: safe(() => (a.getFlags() & 2) !== 0 || a.getObject().get("IRT").isIndirect(), false),
  };
}

function widgetKind(w: mupdf.PDFWidget): WidgetKind {
  const t = w.getFieldType();
  if (t === "checkbox" || t === "radiobutton") return t === "checkbox" ? "checkbox" : "radio";
  if (t === "combobox") return "combo";
  if (t === "listbox") return "list";
  if (t === "signature") return "signature";
  if (t === "button") return "button";
  return "text";
}

// Where the document is in its undo history. MuPDF's own "unsaved" flag also clears when a
// copy is made for printing or signing, so what is saved is tracked by position instead.
const position = () => safe(() => pdf!.getJournal().position, 0);

// The document as it is now, as a separate one to change or write out. The open document itself
// must never be written: that breaks its undo history and every later save (see rebase.ts).
function copyOfPdf(): mupdf.PDFDocument {
  const copy = new mupdf.PDFDocument(bytes.slice());
  if (password !== null) copy.authenticatePassword(password);
  if (position() > 0) rebase(pdf!, copy);
  return copy;
}

// The whole file with its edits. Edits are appended when possible, so signatures stay valid.
function currentFile(): Uint8Array {
  if (position() === 0) return bytes.slice();
  const copy = copyOfPdf();
  try {
    // Only the open document knows it was redacted. Appending would leave the removed content inside.
    const append = safe(() => pdf!.canBeSavedIncrementally() && copy.canBeSavedIncrementally(), false);
    return copy.saveToBuffer(append ? "incremental" : "garbage,compress").asUint8Array().slice();
  } finally {
    copy.destroy();
  }
}

// Edits are journaled so they can be undone.
function edit<T>(label: string, fn: () => T): T {
  if (position() < savedAt) savedAt = -1; // this edit replaces the saved steps
  pdf!.beginOperation(label);
  try {
    const r = fn();
    pdf!.endOperation();
    return r;
  } catch (e) {
    pdf!.abandonOperation();
    throw e;
  }
}

function annotAt(i: number, index: number) {
  const a = pdfPage(i).getAnnotations()[index];
  if (!a) throw new Error("Annotation not found");
  return a;
}

// ---------- rendering ----------

function renderRegion(i: number, scale: number, region: Rect | null): ImageData {
  const p = page(i);
  const [x0, y0, x1, y1] = p.getBounds();
  const bbox: Rect = region
    ? [Math.floor(region[0]), Math.floor(region[1]), Math.ceil(region[2]), Math.ceil(region[3])]
    : [0, 0, Math.ceil((x1 - x0) * scale), Math.ceil((y1 - y0) * scale)];
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, bbox, true);
  pix.clear(255);
  const dev = new mupdf.DrawDevice(mupdf.Matrix.identity, pix);
  p.run(dev, [scale, 0, 0, scale, -x0 * scale, -y0 * scale]);
  dev.close();
  dev.destroy();
  const w = pix.getWidth();
  const h = pix.getHeight();
  const data = new ImageData(new Uint8ClampedArray(pix.getPixels()), w, h);
  pix.destroy();
  return data;
}

function ready(): OpenResult {
  pageCount = doc!.countPages();
  if (pdf) safe(() => pdf!.enableJournal(), undefined);
  stash();
  return { kind: "ok", info: describe() };
}

// Page organizing (src/organize/engine.ts) and tools (src/tools/engine.ts) reach the active document through this.
const pdfContext = {
  pdf: () => {
    if (!pdf) throw new Error("Only PDF documents can be organized.");
    return pdf;
  },
  edit,
  edited: () => position() > 0,
  copy: copyOfPdf,
  file: currentFile,
  restructured: () => {
    dropCaches();
    pageCount = doc!.countPages();
    stash();
    return describe();
  },
  fromPage,
  size: () => bytes.length,
} satisfies OrganizeCtx;
const organize = organizeApi(pdfContext);
const tools = toolsApi({
  ...pdfContext,
  pageText: (i) => {
    const text = readText(i);
    const s = text.asText();
    text.destroy();
    return s;
  },
});

// Shapes, stamps, threads, XFDF, OCR text and word lists (src/engine/markup.ts).
const markup = markupApi({
  pdf: () => pdf,
  pageCount: () => pageCount,
  pdfPage,
  readText,
  get layers() {
    return layers;
  },
  edit,
  invalidate,
  fromPage,
  rectToPage,
  annotInfo,
});

// ---------- API ----------

const api = {
  ...organize,
  ...markup,
  ...tools,
  combine: combinePdfs,
  picturesToPdf,

  // Opens into slot `id` (default: the active one, replacing its document).
  // It never changes which document is active; the UI calls `activate`.
  // `unsaved`: these bytes exist only here, as after signing.
  async open(buffer: ArrayBuffer, id = active, unsaved = false): Promise<OpenResult> {
    return within(id, () => {
      dropCaches();
      doc?.destroy();
      bytes = new Uint8Array(buffer.slice(0));
      doc = mupdf.Document.openDocument(buffer, "application/pdf");
      pdf = doc.asPDF();
      pageCount = 0;
      layers.destroy();
      layers = newLayers();
      savedAt = unsaved ? -1 : 0;
      password = null;
      slots.set(id, { doc, pdf, bytes, pageCount, layers, savedAt, password });
      return doc.needsPassword() ? { kind: "password" } : ready();
    });
  },

  async authenticate(typed: string): Promise<OpenResult> {
    if (!doc || !doc.authenticatePassword(typed)) return { kind: "password" };
    password = typed;
    return ready();
  },

  async _ready(): Promise<OpenResult> {
    return ready();
  },

  async activate(id: number): Promise<void> {
    switchTo(id);
  },

  // Frees a tab's document. Closing the active one leaves no document active.
  async close(id: number): Promise<void> {
    within(id, () => {
      dropCaches();
      doc?.destroy();
      doc = pdf = null;
      bytes = new Uint8Array();
      pageCount = 0;
      layers.destroy();
    });
    slots.delete(id);
  },

  // Open slot ids, for checks.
  async openDocs(): Promise<number[]> {
    return [...slots.keys()];
  },

  // `region` is in device pixels at `scale`; null renders the whole page.
  async render(i: number, scale: number, region: Rect | null): Promise<ImageBitmap> {
    return createImageBitmap(renderRegion(i, scale, region));
  },

  async pageExtras(i: number): Promise<{ links: LinkInfo[]; annots: AnnotInfo[]; widgets: WidgetInfo[] }> {
    const p = page(i);
    const links: LinkInfo[] = safe(
      () =>
        p.getLinks().map((l) => {
          const rect = rectToPage(i, l.getBounds());
          if (l.isExternal()) return { rect, uri: l.getURI() };
          const dest = safe(() => doc!.resolveLinkDestination(l), null);
          return { rect, page: dest?.page ?? -1, y: dest?.y };
        }),
      [],
    );
    if (!pdf) return { links, annots: [], widgets: [] };
    const pp = p as mupdf.PDFPage;
    const annots = pp.getAnnotations().map((a, k) => annotInfo(i, a, k)).filter((a) => a.kind !== "Other");
    const widgets = pp.getWidgets().map((w, k): WidgetInfo => {
      const kind = widgetKind(w);
      return {
        index: k,
        kind,
        rect: rectToPage(i, w.getBounds()),
        name: safe(() => w.getName(), ""),
        value: safe(() => w.getValue(), ""),
        options: kind === "combo" || kind === "list" ? safe(() => w.getOptions(), []) : [],
        readOnly: safe(() => w.isReadOnly(), false),
        multiline: kind === "text" && safe(() => w.isMultiline(), false),
        signed: kind === "signature" && w.getObject().get("V").isDictionary(),
      };
    });
    return { links, annots, widgets };
  },

  // Selection between two points. Words/lines mode snaps the anchors outward.
  async selection(i: number, a: Point, b: Point, mode: "chars" | "words" | "lines"): Promise<{ a: Point; b: Point; quads: Quad[] }> {
    const st = stext(i);
    let pa = fromPage(i, a);
    let pb = fromPage(i, b);
    if (mode !== "chars") {
      const q = st.snap(pa, pb, mode);
      pa = [q[0], (q[1] + q[5]) / 2];
      pb = [q[6], (q[3] + q[7]) / 2];
    }
    const quads = st.highlight(pa, pb, 2000).map((q) => quadToPage(i, q));
    const [ox, oy] = origin(i);
    return { a: [pa[0] - ox, pa[1] - oy], b: [pb[0] - ox, pb[1] - oy], quads };
  },

  async copy(i: number, a: Point, b: Point): Promise<string> {
    return stext(i).copy(fromPage(i, a), fromPage(i, b));
  },

  async pageText(i: number): Promise<string> {
    return stext(i).asText();
  },

  async search(needle: string, from: number, count: number): Promise<SearchHit[]> {
    const hits: SearchHit[] = [];
    const end = Math.min(pageCount, from + count);
    for (let i = from; i < end; i++) {
      for (const quads of stext(i).search(needle, "ignore-case,ignore-diacritics")) hits.push({ page: i, quads: quads.map((q) => quadToPage(i, q)) });
    }
    return hits;
  },

  // The text of the line each hit sits on, for search result previews.
  async hitContexts(hits: SearchHit[]): Promise<string[]> {
    return hits.map((h) => {
      const q = h.quads[0];
      const y = (q[1] + q[5]) / 2;
      const line = stext(h.page).copy(fromPage(h.page, [0, y]), fromPage(h.page, [1e5, y]));
      return line.replace(/\s+/g, " ").trim();
    });
  },

  async annotations(): Promise<AnnotInfo[]> {
    if (!pdf) return [];
    const out: AnnotInfo[] = [];
    for (let i = 0; i < pageCount; i++) {
      pdfPage(i).getAnnotations().forEach((a, k) => {
        const info = annotInfo(i, a, k);
        if (info.kind !== "Other") out.push(info);
      });
    }
    return out;
  },

  async addMarkup(i: number, kind: "Highlight" | "Underline" | "StrikeOut" | "Redact", quads: Quad[], color: RGB): Promise<number> {
    return edit(`Add ${kind}`, () => {
      const p = pdfPage(i);
      const a = p.createAnnotation(kind);
      a.setQuadPoints(quads.map((q) => quadFromPage(i, q)));
      if (kind !== "Redact") a.setColor(color);
      if (kind === "Highlight") a.setOpacity(1);
      a.update();
      p.update();
      return p.getAnnotations().length - 1;
    });
  },

  async addRedactRect(i: number, rect: Rect): Promise<number> {
    return edit("Mark for redaction", () => {
      const p = pdfPage(i);
      const a = p.createAnnotation("Redact");
      const [x0, y0] = fromPage(i, [rect[0], rect[1]]);
      const [x1, y1] = fromPage(i, [rect[2], rect[3]]);
      a.setRect([x0, y0, x1, y1]);
      a.update();
      p.update();
      return p.getAnnotations().length - 1;
    });
  },

  async addNote(i: number, at: Point, text: string, author: string): Promise<number> {
    return edit("Add note", () => {
      const p = pdfPage(i);
      const a = p.createAnnotation("Text");
      const [x, y] = fromPage(i, at);
      a.setRect([x - 10, y - 10, x + 10, y + 10]);
      a.setIcon("Comment");
      a.setColor([0.98, 0.78, 0.25]);
      a.setContents(text);
      if (author) a.setAuthor(author);
      a.update();
      p.update();
      return p.getAnnotations().length - 1;
    });
  },

  async addInk(i: number, strokes: Point[][], color: RGB, width: number, label = "Draw"): Promise<number> {
    return edit(label, () => {
      const p = pdfPage(i);
      const a = p.createAnnotation("Ink");
      a.setInkList(strokes.map((s) => s.map((pt) => fromPage(i, pt))));
      a.setColor(color);
      a.setBorderWidth(width);
      a.update();
      p.update();
      return p.getAnnotations().length - 1;
    });
  },

  async updateAnnot(i: number, index: number, patch: { contents?: string; color?: RGB }): Promise<void> {
    edit("Edit annotation", () => {
      const a = annotAt(i, index);
      if (patch.contents !== undefined) a.setContents(patch.contents);
      if (patch.color) a.setColor(patch.color);
      a.update();
      pdfPage(i).update();
    });
  },

  async deleteAnnot(i: number, index: number): Promise<void> {
    // Takes the comment's replies with it (src/engine/markup.ts).
    await markup.deleteThread(i, index);
  },

  async applyRedactions(): Promise<number[]> {
    const touched: number[] = [];
    edit("Apply redactions", () => {
      for (let i = 0; i < pageCount; i++) {
        const p = pdfPage(i);
        if (p.getAnnotations().some((a) => a.getType() === "Redact")) {
          p.applyRedactions(true);
          p.update();
          touched.push(i);
          layers.delete(i); // it may still hold the redacted words
        }
      }
    });
    dropCaches(); // a loaded page still lists the marks that are gone
    return touched;
  },

  async setWidget(i: number, index: number, value: string | null): Promise<void> {
    edit("Fill form", () => {
      const w = pdfPage(i).getWidgets()[index];
      if (!w) throw new Error("Field not found");
      if (value === null) w.toggle();
      else if (w.isChoice()) w.setChoiceValue(value);
      else w.setTextValue(value);
      w.update();
      pdfPage(i).update();
    });
  },

  async history(): Promise<{ canUndo: boolean; canRedo: boolean; dirty: boolean }> {
    if (!pdf) return { canUndo: false, canRedo: false, dirty: false };
    return {
      canUndo: safe(() => pdf!.canUndo(), false),
      canRedo: safe(() => pdf!.canRedo(), false),
      dirty: position() !== savedAt,
    };
  },

  async undo(): Promise<void> {
    if (pdf?.canUndo()) pdf.undo();
    dropCaches();
  },

  async redo(): Promise<void> {
    if (pdf?.canRedo()) pdf.redo();
    dropCaches();
  },

  // The user has the file as it is now.
  async markSaved(): Promise<void> {
    savedAt = position();
  },

  async save(flatten: boolean): Promise<Uint8Array> {
    if (!pdf) return bytes;
    if (flatten) {
      const copy = copyOfPdf();
      copy.bake(true, true);
      const out = copy.saveToBuffer("garbage,compress").asUint8Array().slice();
      copy.destroy();
      return out;
    }
    // Recognised text goes into the saved file, unless that would break a signature.
    if (layers.size && !readRawSignatures().length) {
      const copy = copyOfPdf();
      try {
        layers.writeTo(copy);
        return copy.saveToBuffer("garbage,compress").asUint8Array().slice();
      } finally {
        copy.destroy();
      }
    }
    return currentFile();
  },

  // `opts` may be the older list of trusted certificates.
  async signatures(opts: VerifyOptions | string[]): Promise<SignatureReport[]> {
    // Read everything from the active document before the first await: a tab switch
    // (api.activate) can run while the module loads.
    const raws = readRawSignatures();
    if (!raws.length) return [];
    const [file, dss] = [bytes, readDss()];
    const { verifySignatures } = await import("./signatures");
    return verifySignatures(file, raws, opts, dss);
  },

  // ---------- trust store & signing (src/engine/trust.ts, sign.ts, ids.ts) ----------

  async describeCerts(ders: string[]): Promise<CertInfo[]> {
    return (await import("./signatures")).describeCerts(ders);
  },

  async readCertFile(file: Uint8Array): Promise<CertInfo[]> {
    return (await import("./signatures")).readCertFile(file);
  },

  // Step 1 of signing: returns the bytes the Signer must sign.
  async signPrepare(spec: SignSpec): Promise<{ tbs: Uint8Array }> {
    if (!pdf) throw new Error("Only PDF documents can be signed.");
    const base = currentFile();
    return (await import("./sign")).prepare(base, spec);
  },

  // Step 2: embeds the signature and returns the signed file (the caller reopens it).
  async signFinish(signature: Uint8Array, relay = false): Promise<Uint8Array> {
    (await import("./net")).setRelay(relay);
    return (await import("./sign")).finish(signature);
  },

  async createCertificate(publicKey: CryptoKey, privateKey: CryptoKey, who: { name: string; email?: string; org?: string }): Promise<string> {
    return (await import("./ids")).createCertificate(publicKey, privateKey, who);
  },

  async importP12(file: Uint8Array, password: string): Promise<{ chain: string[]; key: CryptoKey; keyAlg: "RSA" | "EC"; name: string }> {
    return (await import("./ids")).importP12(file, password);
  },

  async exportP12(key: CryptoKey, chain: string[], password: string, name: string): Promise<Uint8Array> {
    return (await import("./ids")).exportP12(key, chain, password, name);
  },

  async signatureFields(): Promise<{ page: number; rect: Rect; field: string }[]> {
    const out: { page: number; rect: Rect; field: string }[] = [];
    for (const f of collectSignatureFields()) {
      if (f.get("V").isDictionary()) continue;
      const w = f.get("Rect").isArray() ? f : f.get("Kids").get(0);
      const pg = pageIndexOf(w.get("P"));
      const r = w.get("Rect");
      if (pg === null || !r.isArray()) continue;
      const m = pdfPage(pg).getTransform();
      const ra = mupdf.Rect.transform([r.get(0).asNumber(), r.get(1).asNumber(), r.get(2).asNumber(), r.get(3).asNumber()], m);
      out.push({ page: pg, rect: rectToPage(pg, ra), field: fieldName(f) });
    }
    return out;
  },
};

export type EngineAPI = typeof api;

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const { id, method, args } = e.data;
  try {
    const fn = (api as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method];
    const value = await fn(...args);
    const transfer: Transferable[] = value instanceof ImageBitmap ? [value] : [];
    self.postMessage({ id, ok: true, value } satisfies WorkerResponse, transfer);
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies WorkerResponse);
  }
};

// Tell the client it can send requests now (see client.ts).
self.postMessage({ ready: true });
