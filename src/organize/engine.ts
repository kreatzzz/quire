// Page organizing, worker side. worker.ts spreads `organizeApi(ctx)` into its api,
// so every method acts on the active tab's document through `ctx`.

import * as mupdf from "mupdf";
import type { DocInfo, Rect } from "../engine/types";

export interface OrganizeCtx {
  pdf: () => mupdf.PDFDocument;
  edit: <T>(label: string, fn: () => T) => T;
  edited: () => boolean;
  copy: () => mupdf.PDFDocument;
  file: () => Uint8Array;
  // Call after the page tree changes: drops page caches and re-reads the document.
  restructured: () => DocInfo;
  // Page space (origin at the visible top-left) → MuPDF space for page `i`.
  fromPage: (i: number, p: [number, number]) => [number, number];
  // Size of the file as opened.
  size: () => number;
}

// Smallest-size save: dedupe objects, recompress streams, pack objects into streams.
const COMPACT = "garbage=4,compress,compress-images,compress-fonts,clean,objstms";

// Page tree, rotations and crops. The UI compares it to tell whether an undo moved pages.
export interface Structure {
  info: DocInfo;
  key: string;
}

const sorted = (list: number[]) => [...new Set(list)].sort((a, b) => a - b);

function openPdf(buf: ArrayBuffer | Uint8Array): mupdf.PDFDocument {
  const d = new mupdf.PDFDocument(buf instanceof Uint8Array ? buf : new Uint8Array(buf));
  if (d.needsPassword()) {
    d.destroy();
    throw new Error("password");
  }
  return d;
}

// Copy `pages` of `src` (all when omitted) into a new PDF.
function copyPages(src: mupdf.PDFDocument, pages: number[], into = new mupdf.PDFDocument()): mupdf.PDFDocument {
  const map = into.newGraftMap();
  for (const i of pages) map.graftPage(-1, src, i);
  return into;
}

function toBytes(d: mupdf.PDFDocument): Uint8Array {
  const out = d.saveToBuffer(COMPACT).asUint8Array().slice();
  d.destroy();
  return out;
}

export function organizeApi(ctx: OrganizeCtx) {
  const done = (): Structure => {
    const info = ctx.restructured();
    const pdf = ctx.pdf();
    const key = info.pages
      .map((_, i) => {
        const o = pdf.findPage(i);
        return `${o.asIndirect()}/${o.getInheritable("Rotate").toString()}/${o.get("CropBox").toString()}`;
      })
      .join(",");
    return { info, key };
  };

  return {
    // Re-read the document, for after undo or redo changed the page tree.
    async refreshInfo(): Promise<Structure> {
      return done();
    },

    async rotatePages(pages: number[], delta: 90 | -90 | 180): Promise<Structure> {
      ctx.edit(delta < 0 ? "Rotate left" : "Rotate right", () => {
        for (const i of sorted(pages)) {
          const obj = ctx.pdf().findPage(i);
          const r = obj.getInheritable("Rotate");
          const now = r.isNumber() ? r.asNumber() : 0;
          obj.put("Rotate", (((now + delta) % 360) + 360) % 360);
        }
      });
      return done();
    },

    // `order[k]` is the old index of the page that ends up at k.
    async movePages(order: number[]): Promise<Structure> {
      ctx.edit("Move pages", () => ctx.pdf().rearrangePages(order));
      return done();
    },

    async deletePages(pages: number[]): Promise<Structure> {
      ctx.edit(pages.length > 1 ? "Delete pages" : "Delete page", () => {
        for (const i of sorted(pages).reverse()) ctx.pdf().deletePage(i);
      });
      return done();
    },

    // Each copy lands right after its original.
    async duplicatePages(pages: number[]): Promise<Structure> {
      const pdf = ctx.pdf();
      const list = sorted(pages);
      // Graft out and back so the copy shares nothing (annotations included) with the original.
      const tmp = copyPages(pdf, list);
      ctx.edit("Duplicate pages", () => {
        const map = pdf.newGraftMap();
        for (let k = list.length - 1; k >= 0; k--) map.graftPage(list[k] + 1, tmp, k);
      });
      tmp.destroy();
      return done();
    },

    async insertBlank(at: number, width: number, height: number): Promise<Structure> {
      ctx.edit("Insert page", () => {
        const pdf = ctx.pdf();
        pdf.insertPage(at, pdf.addPage([0, 0, width, height], 0, pdf.newDictionary(), ""));
      });
      return done();
    },

    // Inserts every page of another PDF at `at`. Returns how many were added.
    async insertPdf(buf: ArrayBuffer, at: number): Promise<Structure & { added: number }> {
      const src = openPdf(buf);
      const n = src.countPages();
      try {
        ctx.edit("Insert pages", () => {
          const map = ctx.pdf().newGraftMap();
          for (let k = 0; k < n; k++) map.graftPage(at + k, src, k);
        });
      } finally {
        src.destroy();
      }
      return { ...done(), added: n };
    },

    // `rect` is in page space of each page; null removes the crop.
    async cropPages(pages: number[], rect: Rect | null): Promise<Structure> {
      ctx.edit(rect ? "Crop" : "Remove crop", () => {
        for (const i of sorted(pages)) {
          if (!rect) {
            ctx.pdf().findPage(i).delete("CropBox");
            continue;
          }
          const [x0, y0] = ctx.fromPage(i, [rect[0], rect[1]]);
          const [x1, y1] = ctx.fromPage(i, [rect[2], rect[3]]);
          (ctx.pdf().loadPage(i) as mupdf.PDFPage).setPageBox("CropBox", [x0, y0, x1, y1]);
        }
      });
      return done();
    },

    async extractPages(pages: number[]): Promise<Uint8Array> {
      return toBytes(copyPages(ctx.pdf(), sorted(pages)));
    },

    // One file per range of page indices.
    async splitPages(ranges: number[][]): Promise<Uint8Array[]> {
      return ranges.map((r) => toBytes(copyPages(ctx.pdf(), r)));
    },

    // A reduced copy of the document as it is now (edits included), plus its size before.
    async optimize(): Promise<{ before: number; data: Uint8Array }> {
      ctx.pdf(); // throws for other kinds of document
      const before = ctx.edited() ? ctx.file().length : ctx.size();
      const copy = ctx.copy();
      try {
        copy.subsetFonts();
      } catch {
        /* some fonts can't be subset; compression still applies */
      }
      return { before, data: toBytes(copy) };
    },
  };
}

// Combine whole files into one. Needs no open document.
export async function combinePdfs(files: { name: string; data: ArrayBuffer }[]): Promise<Uint8Array> {
  const out = new mupdf.PDFDocument();
  for (const { name, data } of files) {
    let src: mupdf.PDFDocument;
    try {
      src = openPdf(data);
    } catch (e) {
      out.destroy();
      const why = e instanceof Error && e.message === "password" ? "is password-protected" : "isn't a PDF Quire can read";
      throw new Error(`“${name}” ${why}`);
    }
    copyPages(src, Array.from({ length: src.countPages() }, (_, i) => i), out);
    src.destroy();
  }
  return toBytes(out);
}
