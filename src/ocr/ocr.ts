// The recognisers: several Tesseract workers, so a book is read on all but two cores. The
// engine and English come with Quire. Another language is downloaded once, when chosen, and
// kept where tesseract.js itself looks for it (IndexedDB, below).
import { createWorker, type ImageLike, type Worker, type WorkerParams } from "tesseract.js";
import plainCore from "tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url";
import fastCore from "tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js?url";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import { PARAMS, type Recognize } from "./page";

const langUrl = (code: string) => `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${code}/4.0.0_best_int/${code}.traineddata.gz`;

// `mb`: what choosing it downloads.
export const LANGS: { code: string; name: string; mb: number }[] = [
  { code: "eng", name: "English", mb: 0 },
  { code: "ara", name: "Arabic", mb: 1.7 },
  { code: "chi_sim", name: "Chinese (Simplified)", mb: 1.7 },
  { code: "chi_tra", name: "Chinese (Traditional)", mb: 1.7 },
  { code: "ces", name: "Czech", mb: 2.2 },
  { code: "dan", name: "Danish", mb: 1.8 },
  { code: "nld", name: "Dutch", mb: 3 },
  { code: "fin", name: "Finnish", mb: 3.8 },
  { code: "fra", name: "French", mb: 0.7 },
  { code: "deu", name: "German", mb: 1.3 },
  { code: "ell", name: "Greek", mb: 1.3 },
  { code: "heb", name: "Hebrew", mb: 0.6 },
  { code: "hin", name: "Hindi", mb: 1.4 },
  { code: "hun", name: "Hungarian", mb: 2.9 },
  { code: "ind", name: "Indonesian", mb: 1.2 },
  { code: "ita", name: "Italian", mb: 1.7 },
  { code: "jpn", name: "Japanese", mb: 2 },
  { code: "kor", name: "Korean", mb: 1.6 },
  { code: "nor", name: "Norwegian", mb: 2.5 },
  { code: "pol", name: "Polish", mb: 2.6 },
  { code: "por", name: "Portuguese", mb: 1.4 },
  { code: "ron", name: "Romanian", mb: 1.7 },
  { code: "rus", name: "Russian", mb: 2.7 },
  { code: "spa", name: "Spanish", mb: 2.1 },
  { code: "swe", name: "Swedish", mb: 2.5 },
  { code: "tur", name: "Turkish", mb: 2.1 },
  { code: "ukr", name: "Ukrainian", mb: 2.1 },
  { code: "vie", name: "Vietnamese", mb: 1.4 },
];

// (Passing the data in directly hits a tesseract.js 7 bug: it names the language after the bytes.)
const LANG_KEY = (code: string) => `./${code}.traineddata`;
function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("keyval-store");
    open.onupgradeneeded = () => open.result.createObjectStore("keyval");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = run(open.result.transaction("keyval", mode).objectStore("keyval"));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    };
  });
}

async function fetchLanguage(code: string) {
  const have = await idb("readonly", (s) => s.getKey(LANG_KEY(code))).catch(() => undefined);
  if (code === "eng" || have) return;
  const res = await fetch(langUrl(code));
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  // Stored gzipped; tesseract.js unzips what it reads.
  const bytes = new Uint8Array(await res.arrayBuffer());
  await idb("readwrite", (s) => s.put(bytes, LANG_KEY(code)));
}

// A module using one relaxed SIMD instruction: browsers that accept it can run the faster engine.
const RELAXED = [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11];
const corePath = new URL(WebAssembly.validate(new Uint8Array(RELAXED)) ? fastCore : plainCore, location.href).href;

// Two cores stay free for the page and the rest of the computer; each recogniser takes about 150 MB.
const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
export const COUNT = Math.max(1, Math.min(memory < 8 ? 2 : 6, (navigator.hardwareConcurrency || 4) - 2));

export interface Recognizers {
  lang: string;
  all: Recognize[];
  close(): void;
}

export async function startRecognizers(lang: string): Promise<Recognizers> {
  await fetchLanguage(lang);
  const workers: Worker[] = [];
  const close = () => workers.forEach((w) => void w.terminate());
  try {
    await Promise.all(
      Array.from({ length: COUNT }, async () => {
        const w = await createWorker(lang, 1, {
          workerPath: new URL(workerPath, location.href).href,
          workerBlobURL: false,
          corePath,
          langPath: new URL("/ocr", location.href).href,
          cacheMethod: lang === "eng" ? "none" : "readOnly",
        });
        workers.push(w);
        await w.setParameters(PARAMS as Partial<WorkerParams>);
      }),
    );
  } catch (e) {
    close();
    throw e instanceof Error ? e : new Error(String(e));
  }
  return { lang, close, all: workers.map((w) => (image, options) => w.recognize(image as unknown as ImageLike, options, { blocks: true })) };
}
