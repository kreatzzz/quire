// Runs the engine worker in Bun for headless checks: `const call = await loadWorker()`.
// Mocks the few browser globals the worker touches, and serves /trust/eutl.json from disk.
import { readFileSync } from "node:fs";

type Msg = { id: number; ok: boolean; value?: unknown; error?: string };

// `eutl` replaces the bundled trusted list (tests inject synthetic services).
export async function loadWorker(opts: { eutl?: () => string } = {}) {
  const replies = new Map<number, (m: Msg) => void>();
  const g = globalThis as unknown as Record<string, unknown>;
  g.self = { postMessage: (m: Msg) => replies.get(m.id)?.(m), onmessage: null, location: { href: "http://quire.test/" } };
  g.ImageData = class {
    constructor(
      public data: Uint8ClampedArray,
      public width: number,
      public height: number,
    ) {}
  };
  g.createImageBitmap = async (img: { width: number; height: number }) => ({ width: img.width, height: img.height, close() {} });
  g.ImageBitmap = class {};
  const realFetch = globalThis.fetch;
  g.fetch = (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith("/trust/eutl.json")) return Promise.resolve(new Response(opts.eutl?.() ?? readFileSync(new URL("../public/trust/eutl.json", import.meta.url))));
    return realFetch(input, init);
  };
  await import("../src/engine/worker.ts");
  const self = g.self as { onmessage: (e: { data: unknown }) => Promise<void> };
  let id = 0;
  return <T>(method: string, ...args: unknown[]) =>
    new Promise<T>((resolve, reject) => {
      const n = ++id;
      replies.set(n, (m) => (m.ok ? resolve(m.value as T) : reject(new Error(m.error))));
      void self.onmessage({ data: { id: n, method, args } });
    });
}

export const arrayBuffer = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
