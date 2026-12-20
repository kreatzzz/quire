// Two documents in one worker: activate back and forth and check they stay apart.
// `bun scripts/tabs-check.ts [a.pdf] [b.pdf]` (defaults: fixtures/out/sample.pdf, long.pdf)
import { readFileSync } from "node:fs";

type Msg = { id: number; ok: boolean; value?: unknown; error?: string };
const replies = new Map<number, (m: Msg) => void>();
const g = globalThis as unknown as Record<string, unknown>;
g.self = { postMessage: (m: Msg) => replies.get(m.id)?.(m), onmessage: null };
g.ImageBitmap = class {};
g.createImageBitmap = async (d: ImageData) => ({ width: d.width, height: d.height });
g.ImageData = class {
  constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
};
await import("../src/engine/worker.ts");
const self = g.self as { onmessage: (e: { data: unknown }) => Promise<void> };
let id = 0;
const call = <T>(method: string, ...args: unknown[]) =>
  new Promise<T>((resolve, reject) => {
    const n = ++id;
    replies.set(n, (m) => (m.ok ? resolve(m.value as T) : reject(new Error(m.error))));
    void self.onmessage({ data: { id: n, method, args } });
  });
const load = (p: string) => {
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

let failed = 0;
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
  if (!ok) failed++;
};

type Info = { kind: string; info: { pageCount: number } };
type History = { canUndo: boolean; dirty: boolean };
const [pa = "fixtures/out/sample.pdf", pb = "fixtures/out/long.pdf"] = process.argv.slice(2);

const A = 1;
const B = 2;
const a = await call<Info>("open", load(pa), A);
await call("activate", A);
const textA = await call<string>("pageText", 0);
const b = await call<Info>("open", load(pb), B); // opens in the background
check("background open leaves the active document alone", (await call<string>("pageText", 0)) === textA, `${a.info.pageCount} and ${b.info.pageCount} pages`);

await call("activate", B);
const textB = await call<string>("pageText", 0);
check("each slot has its own text", textA !== textB);
const bmpB = await call<{ width: number }>("render", 0, 0.5, null);
check("render in B", bmpB.width > 0);
const word = textB.match(/[A-Za-z]{4,}/)?.[0] ?? "the";
const hitsB = await call<unknown[]>("search", word, 0, b.info.pageCount);
check("search in B", hitsB.length > 0, `“${word}” ×${hitsB.length}`);

await call("activate", A);
check("A's text is back after switching", (await call<string>("pageText", 0)) === textA);
await call("addNote", 0, [100, 100], "only in A", "check");
const histA = await call<History>("history");
check("annotate A", histA.canUndo && histA.dirty);
const annotsA = (await call<unknown[]>("annotations")).length;

await call("activate", B);
const histB = await call<History>("history");
check("B's history is untouched", !histB.canUndo && !histB.dirty);
check("B has none of A's annotations", (await call<unknown[]>("annotations")).length === 0);
await call("addInk", 0, [[[10, 10], [40, 40]]], [0, 0, 0], 1);

await call("activate", A);
check("A keeps its annotation", (await call<unknown[]>("annotations")).length === annotsA);
await call("undo");
check("undo in A only touches A", !(await call<History>("history")).canUndo);
await call("activate", B);
check("B still has its ink", (await call<History>("history")).canUndo);

// Closing frees the slot; the remaining document keeps working.
await call("close", B);
check("close frees B's slot", JSON.stringify(await call<number[]>("openDocs")) === JSON.stringify([A]));
await call("activate", A);
check("A works after B closed", (await call<string>("pageText", 0)) === textA);
await call("close", A);
check("all slots freed", (await call<number[]>("openDocs")).length === 0);

// Legacy callers: open without an id replaces the active document.
await call("open", load(pa));
await call("open", load(pb));
check("open() without an id reuses one slot", (await call<number[]>("openDocs")).length === 1);

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
