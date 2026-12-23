// Reads whole documents with several recognisers at once, the way the app does (src/ocr/auto.ts).
import { cpus } from "node:os";
import { createWorker } from "tesseract.js";
import type { PageInfo } from "../src/engine/types";
import { PARAMS, readPage } from "../src/ocr/page";

type Call = <T>(method: string, ...args: unknown[]) => Promise<T>;

export async function readAll(call: Call, pages: PageInfo[]) {
  const todo = pages.map((_, i) => i);
  await Promise.all(
    Array.from({ length: Math.min(todo.length, cpus().length) }, async () => {
      const worker = await createWorker("eng", 1, { langPath: "public/ocr", cacheMethod: "none" });
      await worker.setParameters(PARAMS as never);
      for (let i = todo.shift(); i !== undefined; i = todo.shift()) {
        const read = await readPage((image, options) => worker.recognize(Buffer.from(image), options, { blocks: true }) as never, (scale, t) => call("ocrImage", i, scale, t), pages[i]);
        await call("addTextLayer", i, read.words, read.matrix);
      }
      await worker.terminate();
    }),
  );
}
