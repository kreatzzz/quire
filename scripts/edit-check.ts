// Annotate a signed PDF, save, reopen: the signature must stay intact. `bun scripts/edit-check.ts <signed.pdf>`
import { readFileSync, writeFileSync } from "node:fs";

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

await call("open", ab(readFileSync(process.argv[2])));
const { quads } = await call<{ quads: number[][] }>("selection", 0, [72, 60], [300, 80], "chars");
await call("addMarkup", 0, "Highlight", quads, [1, 0.8, 0.2]);
await call("addNote", 0, [500, 300], "Check this", "Tester");
await call("addInk", 0, [[[100, 400], [150, 420], [200, 400]]], [0, 0, 0.5], 1.5);
await call("setWidget", 0, 0, "Ada Binder");
console.log("history:", JSON.stringify(await call("history")));
console.log("annots:", (await call<{ kind: string }[]>("annotations")).map((a) => a.kind).join(","));
await call("undo");
console.log("after undo:", (await call<{ kind: string }[]>("annotations")).map((a) => a.kind).join(","));
await call("redo");
const saved = await call<Uint8Array>("save", false);
writeFileSync("fixtures/out/_edited.pdf", saved);
await call("open", ab(saved));
const sigs = await call<{ integrity: string; coversWholeFile: boolean; problems: string[] }[]>("signatures", []);
console.log("reopened sig:", JSON.stringify(sigs.map(({ integrity, coversWholeFile, problems }) => ({ integrity, coversWholeFile, problems }))));
const ex = await call<{ widgets: { name: string; value: string }[]; annots: { kind: string }[] }>("pageExtras", 0);
console.log("reopened widgets:", ex.widgets.map((w) => `${w.name}=${w.value}`).join(", "), "annots:", ex.annots.map((a) => a.kind).join(","));
// Redaction
await call("addRedactRect", 0, [70, 50, 320, 90]);
await call("applyRedactions");
console.log("after redaction text:", JSON.stringify((await call<string>("pageText", 0)).slice(0, 60)));
const flat = await call<Uint8Array>("save", true);
console.log("flattened bytes:", flat.length);
