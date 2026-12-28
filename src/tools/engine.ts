// Everyday PDF tools, worker side: page numbers, watermarks, passwords, pictures and text.
// worker.ts spreads `toolsApi(ctx)` into its api, like the page organizer's.
import * as mupdf from "mupdf";
import { fontDict, measure, winAnsiHex } from "../engine/markup";
import type { OrganizeCtx } from "../organize/engine";

export interface NumberSpec {
  format: "n" | "page" | "of";
  vertical: "top" | "bottom";
  align: "left" | "center" | "right";
  start: number; // the number of the first page
  skipFirst: boolean;
}

export interface WatermarkSpec {
  text: string;
  diagonal: boolean;
  opacity: number;
}

export type PaperSize = "a4" | "letter" | "picture";
export type PictureFormat = "png" | "jpg";

const SIZES = { a4: [595, 842], letter: [612, 792] } as const;
const MARGIN = 28;
const num = (v: number) => String(Math.round(v * 1e4) / 1e4);

// "3", "Page 3" or "3 of 12", for the page at index `i`.
export function pageNumber(spec: NumberSpec, i: number, count: number): string {
  const k = spec.start + i;
  return spec.format === "n" ? `${k}` : spec.format === "page" ? `Page ${k}` : `${k} of ${spec.start + count - 1}`;
}

// The resource dictionary `kind` of a page, made when missing.
function resources(doc: mupdf.PDFDocument, page: mupdf.PDFObject, kind: "Font" | "ExtGState"): mupdf.PDFObject {
  let res = page.getInheritable("Resources");
  if (!res.isDictionary()) res = page.put("Resources", doc.newDictionary()) as mupdf.PDFObject;
  const dict = res.get(kind);
  return dict.isDictionary() ? dict : (res.put(kind, doc.newDictionary()) as mupdf.PDFObject);
}

// Draw over page `i`. `ops` use the page as it is seen: points from its top-left, y down.
// The old content is wrapped in q…Q, so nothing it leaves set affects what is added.
function drawOver(doc: mupdf.PDFDocument, i: number, ops: (width: number, height: number, page: mupdf.PDFObject) => string) {
  const p = doc.loadPage(i) as mupdf.PDFPage;
  const [x0, y0, x1, y1] = p.getBounds();
  const m = mupdf.Matrix.concat(mupdf.Matrix.translate(x0, y0), mupdf.Matrix.invert(p.getTransform()));
  p.destroy();
  const page = doc.findPage(i);
  const body = ops(x1 - x0, y1 - y0, page);
  const old = page.get("Contents");
  const list = doc.newArray();
  list.push(doc.addStream("q\n", {}));
  if (old.isArray()) old.forEach((s) => void list.push(s));
  else if (!old.isNull()) list.push(old);
  list.push(doc.addStream(`\nQ\n/Artifact BMC\nq\n${m.map(num).join(" ")} cm\n${body}\nQ\nEMC\n`, {}));
  page.put("Contents", list);
}

// How a camera says the picture is turned (EXIF orientation, 1 to 8). MuPDF embeds a JPEG as
// it is, and PDF readers ignore this, so the page has to turn it.
export function jpegOrientation(b: Uint8Array): number {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 4 || v.getUint16(0) !== 0xffd8) return 1;
  try {
    for (let at = 2; at + 4 < b.length; ) {
      const marker = v.getUint16(at);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return 1;
      if (marker === 0xffe1 && v.getUint32(at + 4) === 0x45786966) {
        const tiff = at + 10;
        const le = v.getUint16(tiff) === 0x4949;
        const dir = tiff + v.getUint32(tiff + 4, le);
        for (let k = 0; k < v.getUint16(dir, le); k++) {
          const entry = dir + 2 + k * 12;
          if (v.getUint16(entry, le) !== 0x0112) continue;
          const o = v.getUint16(entry + 8, le);
          return o >= 1 && o <= 8 ? o : 1;
        }
        return 1;
      }
      at += 2 + v.getUint16(at + 2);
    }
  } catch {
    /* cut short: treat it as upright */
  }
  return 1;
}

// Where each page of a TIFF starts. Scanners and fax software put several in one file.
// Empty for other pictures.
export function tiffPages(v: DataView): number[] {
  const starts: number[] = [];
  if (v.byteLength < 8) return starts;
  const mark = v.getUint32(0);
  const le = mark === 0x49492a00;
  if (!le && mark !== 0x4d4d002a) return starts;
  try {
    const seen = new Set<number>();
    for (let at = v.getUint32(4, le); at && !seen.has(at); ) {
      seen.add(at);
      const entries = v.getUint16(at, le);
      let preview = false; // a smaller copy of another page
      for (let k = 0; k < entries; k++) {
        const entry = at + 2 + k * 12;
        if (v.getUint16(entry, le) === 254) preview = (v.getUint32(entry + 8, le) & 1) === 1;
      }
      if (!preview) starts.push(at);
      at = v.getUint32(at + 2 + entries * 12, le);
    }
  } catch {
    /* cut short: keep the pages found */
  }
  return starts;
}

// Unit square → unit square for each orientation, as the first four numbers and offset of a matrix (y up).
const TURN: Record<number, number[]> = {
  1: [1, 0, 0, 1, 0, 0],
  2: [-1, 0, 0, 1, 1, 0],
  3: [-1, 0, 0, -1, 1, 1],
  4: [1, 0, 0, -1, 0, 1],
  5: [0, -1, -1, 0, 1, 1],
  6: [0, -1, 1, 0, 0, 1],
  7: [0, 1, 1, 0, 0, 0],
  8: [0, 1, -1, 0, 1, 0],
};

export async function picturesToPdf(files: { name: string; data: ArrayBuffer }[], size: PaperSize): Promise<Uint8Array> {
  const doc = new mupdf.PDFDocument();
  try {
    const add = (name: string, bytes: Uint8Array) => {
      let image: mupdf.Image;
      let ref: mupdf.PDFObject;
      try {
        image = new mupdf.Image(bytes);
        ref = doc.addImage(image);
      } catch {
        throw new Error(`“${name}” isn't a picture Quire can read`);
      }
      const o = jpegOrientation(bytes);
      const [iw, ih] = o > 4 ? [image.getHeight(), image.getWidth()] : [image.getWidth(), image.getHeight()];
      image.destroy();
      // Paper turns to match the picture. "picture" is a page of its shape, as long as A4.
      let [w, h]: readonly number[] = size === "picture" ? [iw, ih].map((v) => (v * 842) / Math.max(iw, ih)) : SIZES[size];
      if (size !== "picture" && iw > ih) [w, h] = [h, w];
      const pad = size === "picture" ? 0 : MARGIN;
      const s = Math.min((w - 2 * pad) / iw, (h - 2 * pad) / ih);
      const [dw, dh] = [iw * s, ih * s];
      const res = doc.newDictionary();
      const xobjects = doc.newDictionary();
      xobjects.put("Im", ref);
      res.put("XObject", xobjects);
      const place = `${num(dw)} 0 0 ${num(dh)} ${num((w - dw) / 2)} ${num((h - dh) / 2)} cm`;
      doc.insertPage(-1, doc.addPage([0, 0, w, h], 0, res, `q ${place} ${TURN[o].join(" ")} cm /Im Do Q`));
    };
    for (const { name, data } of files) {
      const view = new DataView(data);
      const pages = tiffPages(view);
      if (pages.length < 2) add(name, new Uint8Array(data));
      // MuPDF reads the page the header points at, so point it at each in turn.
      else
        for (const at of pages) {
          view.setUint32(4, at, view.getUint8(0) === 0x49);
          add(name, new Uint8Array(data));
        }
    }
    return doc.saveToBuffer("garbage,compress").asUint8Array().slice();
  } finally {
    doc.destroy();
  }
}

export function toolsApi(ctx: OrganizeCtx & { pageText: (i: number) => string }) {
  return {
    async addPageNumbers(spec: NumberSpec): Promise<void> {
      const pdf = ctx.pdf();
      const count = pdf.countPages();
      ctx.edit("Add page numbers", () => {
        const font = fontDict(pdf, "Helvetica");
        for (let i = spec.skipFirst ? 1 : 0; i < count; i++) {
          drawOver(pdf, i, (w, h, page) => {
            resources(pdf, page, "Font").put("QuireNum", font);
            const text = pageNumber(spec, i, count);
            const tw = measure(text) * 10;
            const x = spec.align === "left" ? MARGIN : spec.align === "right" ? w - MARGIN - tw : (w - tw) / 2;
            const y = spec.vertical === "top" ? MARGIN + 7 : h - MARGIN;
            return `0.25 g BT /QuireNum 10 Tf 1 0 0 -1 ${num(x)} ${num(y)} Tm ${winAnsiHex(text)} Tj ET`;
          });
        }
      });
      ctx.restructured();
    },

    async addWatermark(spec: WatermarkSpec): Promise<void> {
      const pdf = ctx.pdf();
      ctx.edit("Add watermark", () => {
        const font = fontDict(pdf, "Helvetica-Bold");
        const state = pdf.addObject({ Type: pdf.newName("ExtGState"), ca: spec.opacity });
        const name = `QuireWm${Math.round(spec.opacity * 100)}`;
        const em = measure(spec.text, "Helvetica-Bold");
        for (let i = 0; i < pdf.countPages(); i++) {
          drawOver(pdf, i, (w, h, page) => {
            resources(pdf, page, "Font").put("QuireWm", font);
            resources(pdf, page, "ExtGState").put(name, state);
            const angle = spec.diagonal ? Math.atan2(h, w) : 0;
            const size = Math.min((spec.diagonal ? 0.65 * Math.hypot(w, h) : 0.75 * w) / em, 0.2 * Math.min(w, h));
            const [c, s] = [Math.cos(angle), Math.sin(angle)];
            // Centred on the page: back half the width along the line, and down half the capital height.
            const [along, down] = [(em * size) / 2, 0.36 * size];
            const x = w / 2 - along * c + down * s;
            const y = h / 2 + along * s + down * c;
            return `/${name} gs 0.45 g BT /QuireWm ${num(size)} Tf ${[c, -s, -s, -c, x, y].map(num).join(" ")} Tm ${winAnsiHex(spec.text)} Tj ET`;
          });
        }
      });
      ctx.restructured();
    },

    // A copy that needs `password` to open.
    async protect(password: string): Promise<Uint8Array> {
      const copy = ctx.copy();
      // MuPDF reads options as a comma-separated list; quotes keep a comma inside the value.
      const value = password.includes(",") ? `"${password}"` : password;
      let out: Uint8Array | null = null;
      try {
        out = copy.saveToBuffer(`garbage,compress,encrypt=aes-256,user-password=${value},owner-password=${value}`).asUint8Array().slice();
      } catch {
        /* an option it can't read; reported below */
      } finally {
        copy.destroy();
      }
      // Never hand over a file its own password doesn't open.
      const test = out && new mupdf.PDFDocument(out.slice());
      const opens = !!test && test.needsPassword() && test.authenticatePassword(password) > 0;
      test?.destroy();
      if (!out || !opens) throw new Error("That password has a character Quire can't use here. Try another.");
      return out;
    },

    // A copy that opens without one. The document is already open, so its password was given.
    async unprotect(): Promise<Uint8Array> {
      const copy = ctx.copy();
      try {
        return copy.saveToBuffer("garbage,compress,encrypt=none").asUint8Array().slice();
      } finally {
        copy.destroy();
      }
    },

    async pagePicture(i: number, dpi: number, format: PictureFormat): Promise<Uint8Array> {
      const p = ctx.pdf().loadPage(i);
      const [x0, y0, x1, y1] = p.getBounds();
      // Posters stay under what other apps can open.
      const scale = Math.min(dpi / 72, 10_000 / Math.max(x1 - x0, y1 - y0));
      const pix = p.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true);
      const out = (format === "png" ? pix.asPNG() : pix.asJPEG(90)).slice();
      pix.destroy();
      p.destroy();
      return out;
    },

    // The words of every page, with a blank line between pages.
    async documentText(): Promise<string> {
      const n = ctx.pdf().countPages();
      return Array.from({ length: n }, (_, i) => ctx.pageText(i).trim()).filter(Boolean).join("\n\n");
    },
  };
}
