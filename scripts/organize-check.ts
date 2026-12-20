// Page organizer checks against the real worker. `bun scripts/organize-check.ts`
// Needs fixtures: cd fixtures && uv run make_fixtures.py
import { readFileSync } from "node:fs";
import * as mupdf from "mupdf";
import type { DocInfo } from "../src/engine/types";
import type { Structure } from "../src/organize/engine";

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
const fixture = (n: string) => ab(readFileSync(`fixtures/out/${n}`));

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `  ${detail}` : ""}`);
  if (!ok) failed++;
}
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// "Chapter n" heads every fixture page, so the first line identifies a page.
const heads = async (n?: number) => {
  const { info } = await call<Structure>("refreshInfo");
  const out: string[] = [];
  for (let i = 0; i < (n ?? info.pageCount); i++) out.push((await call<string>("pageText", i)).trim().split("\n")[0].replace("Chapter ", "C"));
  return out;
};
// Reopen bytes outside the worker: page count and first lines.
function inspect(bytes: Uint8Array) {
  const d = new mupdf.PDFDocument(bytes);
  const n = d.countPages();
  const h = Array.from({ length: n }, (_, i) => d.loadPage(i).toStructuredText().asText().trim().split("\n")[0].replace("Chapter ", "C"));
  d.destroy();
  return h;
}
const C = (...n: number[]) => n.map((k) => `C${k}`);

let info = (await call<{ info: DocInfo }>("open", fixture("sample.pdf"))).info;
check("open sample", info.pageCount === 12);
const w0 = info.pages[0].width;
const h0 = info.pages[0].height;

// Rotate
info = (await call<Structure>("rotatePages", [0, 2], 90)).info;
check("rotate right swaps page size", info.pages[0].width === h0 && info.pages[2].width === h0 && info.pages[1].width === w0);
info = (await call<Structure>("rotatePages", [0], -90)).info;
check("rotate left back", info.pages[0].width === w0);
await call("undo");
info = (await call<Structure>("refreshInfo")).info;
check("undo rotate", info.pages[0].width === h0);
await call("redo");
info = (await call<Structure>("refreshInfo")).info;
check("redo rotate", info.pages[0].width === w0);
await call("undo");
await call("undo");
info = (await call<Structure>("refreshInfo")).info;
check("all rotations undone", info.pages.every((p) => p.width === w0));

// Reorder: move pages 3 and 4 (C4, C5) to the front.
const order = [3, 4, 0, 1, 2, ...Array.from({ length: 7 }, (_, i) => i + 5)];
await call("movePages", order);
check("reorder", eq(await heads(6), C(4, 5, 1, 2, 3, 6)));
await call("undo");
check("undo reorder", eq(await heads(5), C(1, 2, 3, 4, 5)));
await call("redo");
check("redo reorder", eq(await heads(3), C(4, 5, 1)));
const movedKey = (await call<Structure>("refreshInfo")).key;
await call("undo");
check("undo changes the structure key", (await call<Structure>("refreshInfo")).key !== movedKey);

// Delete
info = (await call<Structure>("deletePages", [1, 5, 11])).info;
check("delete 3 pages", info.pageCount === 9 && eq(await heads(), C(1, 3, 4, 5, 7, 8, 9, 10, 11)));
await call("undo");
info = (await call<Structure>("refreshInfo")).info;
check("undo delete", info.pageCount === 12 && eq(await heads(3), C(1, 2, 3)));
await call("redo");
check("redo delete", ((await call<Structure>("refreshInfo")).info).pageCount === 9);
await call("undo");

// Duplicate
info = (await call<Structure>("duplicatePages", [0, 2])).info;
check("duplicate", info.pageCount === 14 && eq(await heads(5), C(1, 1, 2, 3, 3)));
await call("undo");

// Insert blank, sized like its neighbour
info = (await call<Structure>("insertBlank", 1, 300, 400)).info;
check("insert blank", info.pageCount === 13 && info.pages[1].width === 300 && info.pages[1].height === 400 && (await call<string>("pageText", 1)).trim() === "");
await call("undo");

// Insert another PDF at position 2
const r = await call<Structure & { added: number }>("insertPdf", fixture("sample.pdf"), 2);
check("insert from file", r.added === 12 && r.info.pageCount === 24 && eq(await heads(4), C(1, 2, 1, 2)));
await call("undo");
check("undo insert from file", ((await call<Structure>("refreshInfo")).info).pageCount === 12);

// Crop: a 200×100 pt box from (50, 60) on page 0
info = (await call<Structure>("cropPages", [0], [50, 60, 250, 160])).info;
check("crop", Math.round(info.pages[0].width) === 200 && Math.round(info.pages[0].height) === 100 && info.pages[1].width === w0);
info = (await call<Structure>("cropPages", [0], null)).info;
check("remove crop", info.pages[0].width === w0);
await call("undo");
await call("undo");
check("undo crop", ((await call<Structure>("refreshInfo")).info).pages[0].width === w0);

// Extract
const ex = await call<Uint8Array>("extractPages", [4, 1, 7]);
check("extract reopens in order", eq(inspect(ex), C(2, 5, 8)));

// Split by ranges
const parts = await call<Uint8Array[]>("splitPages", [[0, 1, 2], [3, 4, 5, 6, 7, 8], [9, 10, 11]]);
check("split", parts.length === 3 && eq(parts.map((p) => inspect(p).length), [3, 6, 3]) && eq(inspect(parts[1])[0], "C4"));

// Optimize
const { before, data } = await call<{ before: number; data: Uint8Array }>("optimize");
const reduced = inspect(data);
check("optimize reopens", reduced.length === 12 && reduced[11] === "C12", `${before} → ${data.length} bytes`);
check("optimize is smaller", data.length < before);

// Merge (no document needed)
const merged = await call<Uint8Array>("combine", [
  { name: "a.pdf", data: fixture("sample.pdf") },
  { name: "b.pdf", data: fixture("signed.pdf") },
]);
const m = inspect(merged);
check("combine", m.length === 24 && m[0] === "C1" && m[12] === "C1");
let threw = "";
await call("combine", [{ name: "bad.pdf", data: new TextEncoder().encode("nope").buffer }]).catch((e: Error) => (threw = e.message));
check("combine reports a bad file", threw.includes("bad.pdf"), threw);

// Tabs: edits stay with their document.
await call("open", fixture("long.pdf"), 2);
await call("activate", 2);
await call("deletePages", [0]);
const longCount = ((await call<Structure>("refreshInfo")).info).pageCount;
await call("activate", 0);
check("per-tab: other tab untouched", ((await call<Structure>("refreshInfo")).info).pageCount === 12 && longCount === 239);

// Signed document: page edits still work and save (the UI warns first).
await call("open", fixture("signed.pdf"));
await call("rotatePages", [0], 90);
const saved = await call<Uint8Array>("save", false);
const sd = new mupdf.PDFDocument(saved);
check("signed: rotated page saves", sd.findPage(0).get("Rotate").asNumber() === 90);

console.log(failed ? `\n${failed} check(s) failed` : "\nAll organizer checks passed");
process.exit(failed ? 1 : 0);
