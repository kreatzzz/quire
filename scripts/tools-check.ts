// Checks for the everyday tools against the real worker. `bun scripts/tools-check.ts`
// `--out <dir>` also writes the results there, to inspect with other PDF software.
// Needs fixtures: cd fixtures && uv run make_fixtures.py
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as mupdf from "mupdf";
import type { DocInfo } from "../src/engine/types";
import type { NumberSpec } from "../src/tools/engine";
import { arrayBuffer, loadWorker } from "./harness";

const call = await loadWorker();
const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : null;
if (out) mkdirSync(out, { recursive: true });
const keep = (name: string, data: Uint8Array) => out && writeFileSync(`${out}/${name}`, data);
const fixture = (n: string) => arrayBuffer(readFileSync(`fixtures/out/${n}`));

let failed = 0;
function check(name: string, ok: boolean, detail: unknown = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : `  ${detail}`}`);
  if (!ok) failed++;
}
const text = (i: number) => call<string>("pageText", i);
const lastLine = async (i: number) => (await text(i)).trim().split("\n").at(-1);
const numbers: NumberSpec = { format: "of", vertical: "bottom", align: "center", start: 1, skipFirst: true };

// Page numbers
await call("open", fixture("sample.pdf"));
const before = await text(0);
await call("addPageNumbers", numbers);
check("number on page 2", (await lastLine(1)) === "2 of 12", await lastLine(1));
check("number on the last page", (await lastLine(11)) === "12 of 12");
check("first page skipped", (await text(0)) === before);
keep("numbers.pdf", await call<Uint8Array>("save", false));
await call("undo");
check("one undo removes them all", !(await text(1)).includes("of 12") && !(await text(11)).includes("of 12"));
await call("redo");
check("redo brings them back", (await lastLine(5)) === "6 of 12");
await call("undo");

// They sit where the reader sees the bottom, on turned and cropped pages too.
for (const [label, change] of [["turned", ["rotatePages", [1], 90]], ["upside down", ["rotatePages", [1], 180]], ["cropped", ["cropPages", [1], [50, 60, 350, 460]]]] as [string, [string, ...unknown[]]][]) {
  await call(...change);
  await call("addPageNumbers", { ...numbers, format: "page", align: "right" });
  const { info } = await call<{ info: DocInfo }>("refreshInfo");
  const [hit] = await call<{ quads: number[][] }[]>("search", "Page 2", 1, 1);
  const q = hit?.quads[0] ?? [];
  const p = info.pages[1];
  const right = p.width - Math.max(q[0], q[2], q[4], q[6]);
  const bottom = p.height - Math.max(q[1], q[3], q[5], q[7]);
  check(`${label} page: bottom right`, Math.abs(right - 28) < 2 && bottom > 15 && bottom < 30, `${right.toFixed(1)} from the right, ${bottom.toFixed(1)} from the bottom`);
  check(`${label} page: reads left to right`, q[2] > q[0] && q[5] > q[1]);
  keep(`numbers-${label.replace(" ", "-")}.pdf`, await call<Uint8Array>("save", false));
  await call("undo");
  await call("undo");
}

// Watermark
await call("addWatermark", { text: "Draft é", diagonal: true, opacity: 0.15 });
check("watermark on every page", (await call<unknown[]>("search", "Draft é", 0, 12)).length >= 12);
await call("addWatermark", { text: "Second", diagonal: false, opacity: 0.5 });
keep("watermark.pdf", await call<Uint8Array>("save", false));
check("a second watermark keeps the first", (await text(3)).includes("Second") && (await call<unknown[]>("search", "Draft é", 3, 1)).length === 1);
await call("undo");
await call("undo");
check("undo leaves the page as it was", (await text(0)) === before);

// Password
await call("addPageNumbers", numbers);
for (const password of ["simple", "with, comma", "नमस्ते", `q"u'o=te \\`]) {
  const file = await call<Uint8Array>("protect", password);
  const d = new mupdf.PDFDocument(file.slice());
  check(`password ${JSON.stringify(password)}`, d.needsPassword() && !d.authenticatePassword("wrong") && !d.authenticatePassword("") && d.authenticatePassword(password) > 0 && d.countPages() === 12);
  d.destroy();
  if (password === "with, comma") keep("protected.pdf", file);
}
let refused = "";
await call("protect", `both " and , here`).catch((e: Error) => (refused = e.message));
check("a password it can't write is refused, never saved wrong", refused.includes("Try another"), refused);
const locked = await call<Uint8Array>("protect", "secret");
check("the open document stays unlocked", !new mupdf.PDFDocument(await call<Uint8Array>("save", false)).needsPassword());

// Remove it again, with an edit made after opening
check("asks for the password", (await call<{ kind: string }>("open", arrayBuffer(locked))).kind === "password");
await call("authenticate", "secret");
await call("deletePages", [0]);
const freed = await call<Uint8Array>("unprotect");
const free = new mupdf.PDFDocument(freed.slice());
check("copy without the password", !free.needsPassword() && free.countPages() === 11 && free.loadPage(0).toStructuredText().asText().includes("2 of 12"));
keep("unprotected.pdf", freed);

// Pages to pictures
await call("open", fixture("sample.pdf"));
const png = await call<Uint8Array>("pagePicture", 0, 150, "png");
const jpg = await call<Uint8Array>("pagePicture", 0, 300, "jpg");
const { info } = await call<{ info: DocInfo }>("refreshInfo");
const [pi, ji] = [new mupdf.Image(png), new mupdf.Image(jpg)];
check("PNG size", png[1] === 0x50 && Math.abs(pi.getWidth() - (info.pages[0].width * 150) / 72) <= 1, `${pi.getWidth()}×${pi.getHeight()}`);
check("JPG size", jpg[0] === 0xff && Math.abs(ji.getHeight() - (info.pages[0].height * 300) / 72) <= 1, `${ji.getWidth()}×${ji.getHeight()}`);

// Text
const all = await call<string>("documentText");
check("text of every page, in order", all.indexOf("Chapter 1") >= 0 && all.indexOf("Chapter 1") < all.indexOf("Chapter 12"));

// Pictures to PDF: 40×20, red left half, blue right half
const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 40, 20], false);
const px = pix.getPixels();
for (let k = 0; k < px.length; k += 3) px.set((k / 3) % 40 < 20 ? [255, 0, 0] : [0, 0, 255], k);
const plain = pix.asJPEG(95).slice();
const turned = (o: number) => {
  const exif = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0];
  return new Uint8Array([...plain.slice(0, 2), ...exif, ...plain.slice(2)]);
};
const pdf = await call<Uint8Array>(
  "picturesToPdf",
  [plain, pix.asPNG().slice(), turned(3), turned(6), turned(8)].map((d, k) => ({ name: `${k}`, data: arrayBuffer(d) })),
  "picture",
);
keep("pictures.pdf", pdf);
const made = new mupdf.PDFDocument(pdf.slice());
// Which half is red, as the page is seen.
const redSide = (i: number) => {
  const p = made.loadPage(i).toPixmap(mupdf.Matrix.scale(0.1, 0.1), mupdf.ColorSpace.DeviceRGB, false);
  const [w, h, s, d] = [p.getWidth(), p.getHeight(), p.getStride(), p.getPixels()];
  const red = (x: number, y: number) => d[Math.floor(y * h) * s + Math.floor(x * w) * 3] > 128;
  return red(0.25, 0.5) && !red(0.75, 0.5) ? "left" : red(0.75, 0.5) && !red(0.25, 0.5) ? "right" : red(0.5, 0.25) ? "top" : "bottom";
};
check("pictures upright, by camera orientation", [0, 1, 2, 3, 4].map(redSide).join() === "left,left,right,top,bottom", [0, 1, 2, 3, 4].map(redSide).join());
check("page takes the picture's shape", made.loadPage(0).getBounds()[2] === 842 && made.loadPage(3).getBounds()[3] === 842);
const a4 = new mupdf.PDFDocument(await call<Uint8Array>("picturesToPdf", [{ name: "a", data: arrayBuffer(plain) }], "a4"));
check("A4 turns to match a wide picture", a4.loadPage(0).getBounds().join() === "0,0,842,595");

// A TIFF with a red page, a small preview of it, and a blue page
function tiff(...dirs: { rgb: number[]; width: number; preview?: boolean }[]) {
  const size = 2 + 10 * 12 + 4 + 6 + 3 * 64;
  const v = new DataView(new ArrayBuffer(8 + dirs.length * size));
  v.setUint32(0, 0x49492a00);
  v.setUint32(4, 8, true);
  dirs.forEach(({ rgb, width, preview }, i) => {
    const at = 8 + i * size;
    const bits = at + 2 + 10 * 12 + 4;
    const tags = [[254, 4, 1, preview ? 1 : 0], [256, 3, 1, width], [257, 3, 1, 8], [258, 3, 3, bits], [259, 3, 1, 1], [262, 3, 1, 2], [273, 4, 1, bits + 6], [277, 3, 1, 3], [278, 3, 1, 8], [279, 4, 1, width * 8 * 3]];
    v.setUint16(at, tags.length, true);
    tags.forEach(([tag, type, n, value], k) => {
      const e = at + 2 + k * 12;
      v.setUint16(e, tag, true);
      v.setUint16(e + 2, type, true);
      v.setUint32(e + 4, n, true);
      v.setUint32(e + 8, value, true);
    });
    v.setUint32(bits - 4, i + 1 < dirs.length ? at + size : 0, true);
    for (let c = 0; c < 3; c++) v.setUint16(bits + c * 2, 8, true);
    for (let p = 0; p < width * 8 * 3; p++) v.setUint8(bits + 6 + p, rgb[p % 3]);
  });
  return v.buffer;
}
const scan = tiff({ rgb: [255, 0, 0], width: 8 }, { rgb: [255, 0, 0], width: 4, preview: true }, { rgb: [0, 0, 255], width: 8 });
const scanned = new mupdf.PDFDocument(await call<Uint8Array>("picturesToPdf", [{ name: "scan.tif", data: scan }], "picture"));
const colours = Array.from({ length: scanned.countPages() }, (_, i) => scanned.loadPage(i).toPixmap(mupdf.Matrix.scale(0.1, 0.1), mupdf.ColorSpace.DeviceRGB, false).getPixels().slice(0, 3).join());
check("every page of a TIFF, without its previews", colours.join(" ") === "255,0,0 0,0,255", colours.join(" "));

let bad = "";
await call("picturesToPdf", [{ name: "notes.txt", data: new TextEncoder().encode("hello").buffer }], "a4").catch((e: Error) => (bad = e.message));
check("says which file isn't a picture", bad.includes("notes.txt"), bad);

console.log(failed ? `\n${failed} check(s) failed` : "\nAll tool checks passed");
process.exit(failed ? 1 : 0);
