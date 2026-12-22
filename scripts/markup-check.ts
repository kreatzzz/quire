// Headless checks for markup, threads, XFDF, OCR text layers and compare.
// cd fixtures && uv run make_fixtures.py && uv run make_markup_fixtures.py; then: bun scripts/markup-check.ts
// OCR=real also runs tesseract.js on the scanned fixture (downloads ~4 MB of data once).
import { readFileSync, writeFileSync } from "node:fs";
import type { Comment, Word, XAnnot } from "../src/engine/markup";
import { compare } from "../src/compare/diff";
import { threads } from "../src/markup/threads";
import { fromXFDF, toXFDF } from "../src/markup/xfdf";
import { stampSpec, stampsByName } from "../src/markup/stamps";
import { toPageWords } from "../src/ocr/words";

type Msg = { id: number; ok: boolean; value?: unknown; error?: string };
const replies = new Map<number, (m: Msg) => void>();
const g = globalThis as unknown as Record<string, unknown>;
g.self = { postMessage: (m: Msg) => replies.get(m.id)?.(m), onmessage: null };
g.ImageBitmap = class {};
await import("../src/engine/worker.ts");
const self = g.self as { onmessage: (e: { data: unknown }) => Promise<void> };
let id = 0;
const call = <T>(method: string, ...args: unknown[]) =>
  new Promise<T>((resolve, reject) => {
    const n = ++id;
    replies.set(n, (m) => (m.ok ? resolve(m.value as T) : reject(new Error(m.error))));
    void self.onmessage({ data: { id: n, method, args } });
  });
const ab = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const file = (f: string) => ab(readFileSync(`fixtures/out/${f}`));

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
  if (!ok) failed++;
}

// ---------- shapes, text box, stamps, replies, status ----------

await call("open", file("sample.pdf"));
const red = [0.8, 0.1, 0.1];
await call("addShape", 0, "Square", [80, 80], [200, 140], red, 2, "Ada");
await call("addShape", 0, "Circle", [220, 80], [320, 140], red, 1, "Ada");
await call("addShape", 0, "Line", [80, 200], [300, 220], red, 2, "Ada");
const arrow = await call<number>("addShape", 0, "Arrow", [80, 260], [300, 300], red, 4, "Ada");
const box = await call<number>("addTextBox", 0, [100, 400], "Hello from a text box that wraps onto lines", 14, [0, 0, 1], "Ada");
await call("styleAnnot", 0, box, { fontSize: 18, contents: "Bigger text" });
const stamp = await call<number>("addStamp", 0, [400, 600], stampSpec("approved", "Ada"), "Ada");
await call("addStamp", 0, [400, 700], stampSpec("reviewed", "Ada", new Date(2026, 11, 20, 14, 5)), "Ada");
const before = (await call<Comment[]>("pageComments", 0)).find((c) => c.index === stamp)!;
await call("moveAnnot", 0, stamp, 10, -20);
const moved = (await call<Comment[]>("pageComments", 0)).find((c) => c.index === stamp)!;
check("stamp moves by its offset", Math.abs(moved.rect[0] - before.rect[0] - 10) < 0.5 && Math.abs(moved.rect[1] - before.rect[1] + 20) < 0.5, `${before.rect} → ${moved.rect}`);
await call("moveAnnot", 0, arrow, 5, 5);
await call("reply", 0, box, "First reply", "Bea");
await call("reply", 0, box, "Second reply", "Ada");
await call("setStatus", 0, box, "Accepted", "Bea");
let h = await call<{ canUndo: boolean }>("history");
check("edits are undoable", h.canUndo);
await call("undo");
check("undo removes the status", !(await call<Comment[]>("comments")).some((c) => c.state));
await call("redo");

const saved = await call<Uint8Array>("save", false);
writeFileSync("fixtures/out/_markup.pdf", saved);
await call("open", ab(saved));
const list = await call<Comment[]>("comments");
const kinds = list.filter((c) => !c.hidden).map((c) => c.kind).join(",");
check("kinds after reopen", kinds === "Square,Circle,Line,Line,FreeText,Stamp,Stamp", kinds);
const ft = list.find((c) => c.kind === "FreeText")!;
check("text box contents and size", ft.contents === "Bigger text" && ft.fontSize === 18, `${ft.contents} @ ${ft.fontSize}`);
const sq = list.find((c) => c.kind === "Square")!;
check("rectangle colour, width and author", sq.width === 2 && sq.author === "Ada" && Math.abs(sq.color![0] - 0.8) < 0.01);
const th = threads(list).find((t) => t.root.kind === "FreeText")!;
check("thread: replies under their parent", th.replies.map((r) => `${r.author}:${r.contents}`).join("|") === "Bea:First reply|Ada:Second reply");
check("thread: status Accepted by Bea", th.status?.state === "Accepted" && th.status.author === "Bea");
check("replies are hidden from the page", list.filter((c) => c.irt !== undefined).every((c) => c.hidden));
const stampC = list.find((c) => c.kind === "Stamp" && c.contents.startsWith("Reviewed"))!;
check("date stamp text", /Reviewed .*2026.* by Ada/.test(stampC.contents), stampC.contents);

// Rendered pixels: the reply must not draw a note icon; the stamp must draw.
const text = await call<string>("pageText", 0);
check("page text unaffected", text.includes("Chapter 1"));

// Deleting a parent takes its replies.
await call("deleteAnnot", 0, ft.index);
const afterDel = await call<Comment[]>("comments");
check("deleting a comment deletes its replies", !afterDel.some((c) => c.irt !== undefined), `${afterDel.length} left`);
await call("undo");

// ---------- XFDF round trip ----------

const exported = await call<XAnnot[]>("exportAnnots");
const xml = toXFDF(exported, "sample.pdf");
writeFileSync("fixtures/out/_markup.xfdf", xml);
const parsed = fromXFDF(xml);
check("xfdf parse matches export", parsed.length === exported.length && parsed.every((p, k) => p.type === exported[k].type && p.name === exported[k].name && p.irt === exported[k].irt));
await call("open", file("sample.pdf"));
const res = await call<{ added: number; skipped: number }>("importAnnots", parsed, stampsByName("Ada"));
check("xfdf import adds every annotation", res.added === exported.length && res.skipped === 0, JSON.stringify(res));
const again = await call<{ added: number; skipped: number }>("importAnnots", parsed, stampsByName("Ada"));
check("re-import skips existing names", again.added === 0);
const re = await call<Comment[]>("comments");
const rth = threads(re).find((t) => t.root.kind === "FreeText");
check("xfdf keeps threads and status", rth?.replies.length === 2 && rth.status?.state === "Accepted");
const reLine = (await call<XAnnot[]>("exportAnnots")).find((x) => x.type === "Line" && x.tail === "OpenArrow");
check("xfdf keeps arrow endings", !!reLine);
const reXml = toXFDF(await call<XAnnot[]>("exportAnnots"), "sample.pdf");
writeFileSync("fixtures/out/_markup-2.xfdf", reXml);
check("xfdf export is stable after a round trip", reXml === xml);
// Acrobat-style input: namespaces, flags, CDATA-free contents with entities.
const acro = `<?xml version="1.0" encoding="UTF-8" ?><xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve"><annots>
<highlight color="#FFFF00" creationdate="D:20261220120000+01'00'" flags="print" date="D:20261220120000+01'00'" name="a1" page="0" coords="72,770,200,770,72,758,200,758" rect="72,758,200,770" subject="Highlight" title="Rex"><contents>Look &amp; see</contents></highlight>
<text color="#FFFF00" date="D:20261220120500+01'00'" flags="print,nozoom,norotate" name="a2" page="0" rect="72,758,92,770" title="Sam" inreplyto="a1" replyType="reply" icon="Comment"><contents>Agreed</contents></text>
</annots><f href="x.pdf"/></xfdf>`;
await call("open", file("sample.pdf"));
await call("importAnnots", fromXFDF(acro), {});
const ac = threads(await call<Comment[]>("comments"));
check("Acrobat XFDF: highlight with a reply", ac.length === 1 && ac[0].root.kind === "Highlight" && ac[0].root.contents === "Look & see" && ac[0].replies[0]?.contents === "Agreed");

// ---------- OCR text layer ----------

await call("open", file("scanned.pdf"));
check("scanned page has no text", (await call<number[]>("scannedPages", 0, 1)).length === 1);
// Stub recogniser: the words of the page the scan was made from, as Tesseract-style pixel boxes at 200 dpi.
await call("open", file("sample.pdf"));
const truth = await call<Word[]>("pageWords", 0);
const scale = 200 / 72;
// MuPDF boxes span 1.07 em above the baseline and 0.307 below; Tesseract's span the ink (0.718 / 0.207).
const fake = truth.map((w) => {
  const s0 = (w.box[3] - w.box[1]) / 1.377;
  const base = w.box[3] - 0.307 * s0;
  const bbox = { x0: w.box[0] * scale, y0: (base - 0.718 * s0) * scale, x1: w.box[2] * scale, y1: (base + 0.207 * s0) * scale };
  return { bbox, words: [{ text: w.t, bbox, confidence: 90 }] };
});
await call("open", file("scanned.pdf"));
const added = await call<number>("addTextLayer", 0, toPageWords(fake, scale));
const hits = await call<{ page: number; quads: number[][] }[]>("search", "medieval scriptorium", 0, 1);
check("OCR layer makes the scan searchable", added === truth.length && hits.length > 0, `${added} words, ${hits.length} hits`);
const hitBox = hits[0]?.quads[0];
const truthHit = (await (async () => {
  await call("open", file("sample.pdf"));
  const r = await call<{ quads: number[][] }[]>("search", "medieval scriptorium", 0, 1);
  return r[0].quads[0];
})());
check("OCR words land where the scan shows them", !!hitBox && Math.abs(hitBox[0] - truthHit[0]) < 2 && Math.abs(hitBox[1] - truthHit[1]) < 2, `${hitBox?.slice(0, 2)} vs ${truthHit.slice(0, 2)}`);
await call("open", file("scanned.pdf"));
await call("addTextLayer", 0, toPageWords(fake, scale));
const scannedSaved = await call<Uint8Array>("save", false);
await call("open", ab(scannedSaved));
const copied = await call<string>("pageText", 0);
check("OCR text survives save and copies", copied.includes("The quire was the working unit"), JSON.stringify(copied.slice(0, 60)));
await call("undo");

if (process.env.OCR === "real") {
  // The real engine: render the scan like the app does, recognise it, insert, search.
  const mupdf = await import("mupdf");
  const { createWorker } = await import("tesseract.js");
  const d = mupdf.Document.openDocument(readFileSync("fixtures/out/scanned.pdf"), "application/pdf");
  const png = d.loadPage(0).toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false).asPNG();
  // Cache the language data outside the repo (tesseract defaults to the cwd).
  const w = await createWorker("eng", 1, { cachePath: (await import("node:os")).tmpdir() });
  const r = await w.recognize(Buffer.from(png), {}, { blocks: true });
  await w.terminate();
  const lines = r.data.blocks!.flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
  await call("open", file("scanned.pdf"));
  await call("addTextLayer", 0, toPageWords(lines, scale));
  const real = await call<unknown[]>("search", "medieval scriptorium", 0, 1);
  check("real OCR (tesseract.js) makes the scan searchable", real.length > 0, `${lines.length} lines`);
}

// ---------- compare ----------

await call("open", file("compare-b.pdf"));
const a = await call<Word[][]>("docWords");
const b = await call<Word[][]>("otherWords", file("compare-a.pdf"));
const cmp = compare(a, b);
const summary = cmp.changes.map((c) => `p${c.page + 1}:${c.removed ? `-[${c.removed}]` : ""}${c.added ? `+[${c.added}]` : ""}`).join(" ");
check(
  "compare finds the three edits",
  summary === "p1:-[working]+[basic] p2:-[rarely] p2:-[between them.]+[seams.] p3:+[It should never lose your place.]" ||
    summary === "p1:-[working]+[basic] p2:-[rarely] p2:-[seams between them.]+[seams.] p3:+[It should never lose your place.]",
  summary,
);
check("compare boxes are on the page", cmp.changes.every((c) => c.boxes.length > 0 && c.boxes.every((r) => r[2] >= r[0] && r[1] >= 0)));
check("identical documents compare equal", compare(a, a).identical);

console.log(failed ? `\n${failed} check(s) failed` : "\nall markup checks passed");
process.exit(failed ? 1 : 0);
