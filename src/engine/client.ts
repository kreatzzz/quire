import type { EngineAPI } from "./worker";
import type { WorkerResponse } from "./types";

type Remote<T> = { [K in keyof T]: T[K] extends (...a: infer A) => Promise<infer R> ? (...a: A) => Promise<R> : never };

const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
let nextId = 1;

worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
  const msg = e.data;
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
        worker.postMessage({ id, method, args }, transfer);
      }),
});
