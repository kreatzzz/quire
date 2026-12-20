// Headless check of the engine worker: run with `bun scripts/engine-check.ts <pdf>...`.
import { readFileSync } from "node:fs";

type Msg = { id: number; ok: boolean; value?: unknown; error?: string };
const replies = new Map<number, (m: Msg) => void>();
const g = globalThis as unknown as Record<string, unknown>;
g.self = { postMessage: (m: Msg) => replies.get(m.id)?.(m), onmessage: null };
g.ImageData = class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} };
g.createImageBitmap = async (img: { width: number; height: number }) => ({ width: img.width, height: img.height, close() {} });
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

for (const path of process.argv.slice(2)) {
  const buf = readFileSync(path);
  const open = await call<{ kind: string; info: { pageCount: number; outline: unknown[]; hasSignatureFields: boolean; versions: number; meta: object } }>(
    "open",
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  );
  const info = open.info;
  console.log(`\n== ${path}: ${info.pageCount} pages, outline ${info.outline.length}, versions ${info.versions}, sigFields ${info.hasSignatureFields}`);
  const bmp = await call<{ width: number; height: number }>("render", 0, 2, null);
  console.log("render p1 @2x:", bmp.width, "x", bmp.height);
  const tile = await call<{ width: number; height: number }>("render", 0, 8, [100, 100, 900, 700]);
  console.log("tile:", tile.width, "x", tile.height);
  const hits = await call<unknown[]>("search", "binder", 0, 4);
  console.log("search 'binder' in p1-4:", hits.length, "hits; ctx:", (await call<string[]>("hitContexts", hits.slice(0, 1)))[0]);
  const extras = await call<{ widgets: { kind: string; name: string; value: string }[]; links: unknown[]; annots: unknown[] }>("pageExtras", 0);
  console.log("widgets:", extras.widgets.map((w) => `${w.kind}:${w.name}=${w.value}`).join(", ") || "none");
  const sel = (await call<{ quads: unknown[] }>("selection", 0, [72, 60], [300, 80], "words")).quads;
  console.log("selection quads:", sel.length, "copy:", JSON.stringify((await call<string>("copy", 0, [72, 60], [300, 80])).slice(0, 40)));
  if (info.hasSignatureFields) {
    const sigs = await call<Record<string, unknown>[]>("signatures", []);
    for (const s of sigs) {
      const { certificate, chain, ...rest } = s as { certificate: { subject: string; selfSigned: boolean; fingerprint: string } | null; chain: unknown[] };
      console.log("sig:", JSON.stringify({ ...rest, cert: certificate && { subject: certificate.subject, selfSigned: certificate.selfSigned } }));
    }
    const der = (sigs[0]?.certificate as { der: string } | null)?.der;
    if (der) {
      const again = await call<{ trust: string }[]>("signatures", [der]);
      console.log("with trust pinned:", again.map((s) => s.trust).join(","));
    }
    console.log("empty sig fields:", JSON.stringify(await call("signatureFields")));
  }
}
