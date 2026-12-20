// Worker side of markup: shapes, text boxes, stamps, comment threads, the
// XFDF bridge, OCR text layers and word lists for compare / read aloud.
// worker.ts spreads `markupApi(ctx)` into its api, so these run on the active tab.

import * as mupdf from "mupdf";
import type { AnnotInfo, Point, Rect, RGB } from "./types";

export interface MarkupCtx {
  pdf(): mupdf.PDFDocument | null;
  pageCount(): number;
  pdfPage(i: number): mupdf.PDFPage;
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
function measure(s: string, name = "Helvetica") {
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

const fontDict = (doc: mupdf.PDFDocument, base: string) =>
  doc.addObject({ Type: doc.newName("Font"), Subtype: doc.newName("Type1"), BaseFont: doc.newName(base), Encoding: doc.newName("WinAnsiEncoding") });

const n = (v: number) => (Math.round(v * 100) / 100).toString();
const rgb = (c: RGB) => c.map(n).join(" ");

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
      created: safe(() => a.getCreationDate().getTime(), undefined),
    };
  }

  // Words with boxes, in reading order as MuPDF extracts them.
  function wordsOf(page: mupdf.Page, origin: Point): Word[] {
    const out: Word[] = [];
    let t = "";
    let box: Rect | null = null;
    const flush = () => {
      if (t && box) out.push({ t, box: [box[0] - origin[0], box[1] - origin[1], box[2] - origin[0], box[3] - origin[1]] });
      t = "";
      box = null;
    };
    const st = page.toStructuredText("preserve-whitespace");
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

    async pageHasText(i: number): Promise<boolean> {
      const p = ctx.pdfPage(i);
      const st = p.toStructuredText("preserve-whitespace");
      const has = st.asText().trim().length > 0;
      st.destroy();
      return has;
    },

    // Invisible (render mode 3) Helvetica text, one run per word, stretched to its box,
    // so search, selection and copy work on a scanned page.
    async addTextLayer(i: number, words: Word[]): Promise<number> {
      const d = doc();
      const usable = words.filter((w) => w.t.trim() && w.box[2] > w.box[0] && w.box[3] > w.box[1]);
      if (!usable.length) return 0;
      ctx.edit("Recognize text", () => {
        const p = ctx.pdfPage(i);
        const po = p.getObject();
        // Page space → PDF user space, so word boxes can be written as measured.
        const [ox, oy] = ctx.fromPage(i, [0, 0]);
        const m = mupdf.Matrix.concat(mupdf.Matrix.translate(ox, oy), mupdf.Matrix.invert(p.getTransform()));
        const ops = ["Q q", `${m.map(n).join(" ")} cm`, "BT 3 Tr"];
        for (const w of usable) {
          const [x0, y0, x1, y1] = w.box;
          // Boxes run from ascender to descender: 0.718 + 0.207 em in Helvetica.
          const size = (y1 - y0) / 0.925;
          const natural = measure(w.t) * size;
          const tz = natural > 0 ? ((x1 - x0) / natural) * 100 : 100;
          ops.push(`/QOcr ${n(size)} Tf ${n(tz)} Tz 1 0 0 -1 ${n(x0)} ${n(y1 - size * 0.207)} Tm ${winAnsiHex(w.t)} Tj`);
        }
        ops.push("ET Q");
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
        let fontsDict = res.get("Font");
        if (!fontsDict.isDictionary()) {
          fontsDict = d.newDictionary();
          res.put("Font", fontsDict);
        }
        if (fontsDict.get("QOcr").isNull()) fontsDict.put("QOcr", fontDict(d, "Helvetica"));
        // Wrap the old content in q … Q so its graphics state can't leak into ours.
        const old = po.get("Contents");
        const contents = d.newArray();
        contents.push(d.addStream("q\n", {}));
        if (old.isArray()) old.forEach((v) => contents.push(v));
        else if (!old.isNull()) contents.push(old);
        contents.push(d.addStream(ops.join("\n"), {}));
        po.put("Contents", contents);
        ctx.invalidate(i);
      });
      return usable.length;
    },

    // ---------- words (compare, read aloud) ----------

    async pageWords(i: number): Promise<Word[]> {
      return wordsOf(ctx.pdfPage(i), ctx.fromPage(i, [0, 0]));
    },

    async docWords(): Promise<Word[][]> {
      return Array.from({ length: ctx.pageCount() }, (_, i) => wordsOf(ctx.pdfPage(i), ctx.fromPage(i, [0, 0])));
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
          pages.push(wordsOf(p, [x0, y0]));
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

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
