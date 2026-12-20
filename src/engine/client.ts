import type { EngineAPI } from "./worker";
import type { WorkerResponse } from "./types";

type Remote<T> = { [K in keyof T]: T[K] extends (...a: infer A) => Promise<infer R> ? (...a: A) => Promise<R> : never };

const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
let nextId = 1;
// Messages posted while MuPDF's wasm is still booting are lost (the worker's handler
// isn't installed yet), so hold them until the worker says it is ready.
let ready = false;
const held: [unknown, Transferable[]][] = [];

worker.onmessage = (e: MessageEvent<WorkerResponse | { ready: true }>) => {
  const msg = e.data;
  if ("ready" in msg) {
    ready = true;
    for (const [m, t] of held.splice(0)) worker.postMessage(m, t);
    return;
  }
  const p = pending.get(msg.id);
  if (!p) return;
  pending.delete(msg.id);
  if (msg.ok) p.resolve(msg.value);
  else p.reject(new Error(msg.error));
};

// A typed proxy: engine.render(...) posts a message and resolves with the reply.
export const engine = new Proxy({} as Remote<EngineAPI>, {
  get: (_t, method: string) =>
    (...args: unknown[]) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        const transfer = args.filter((a): a is ArrayBuffer => a instanceof ArrayBuffer);
        if (ready) worker.postMessage({ id, method, args }, transfer);
        else held.push([{ id, method, args }, transfer]);
      }),
});
