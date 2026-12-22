// OCR for scanned pages. This module and tesseract.js load only when someone
// runs "Recognize text…". The engine (~1 MB) and language data (0.6–4 MB each)
// come from jsDelivr the first time. The engine is kept in Cache Storage; language
// data goes where tesseract.js itself looks for it (IndexedDB, below).
import { createWorker, type ImageLike, type Worker, type WorkerParams } from "tesseract.js";
import { engine } from "../engine/client";
import { search } from "../actions";
import { bumpPages, get, set, textChanged } from "../store";
import { PARAMS, readPage, type ReadOptions } from "./page";
import type { Turn } from "./words";

const CORE = "https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0/tesseract-core-simd-lstm.wasm.js";
const WORKER = "https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/worker.min.js";
const langUrl = (code: string) => `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${code}/4.0.0_best_int/${code}.traineddata.gz`;
const CACHE = "quire-ocr-v1";

// Download sizes as served (compressed), for the sheet's "downloads … once" line.
export const LANGS: { code: string; name: string; mb: number }[] = [
  { code: "eng", name: "English", mb: 3 },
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
export const ENGINE_MB = 1.2;

async function cache() {
  try {
    return await caches.open(CACHE);
  } catch {
    return null; // no Cache Storage (insecure origin, private mode): download each time
  }
}

// tesseract.js reads language data from idb-keyval's default store, keyed by path.
// We fill it ourselves so the download shows progress. (Passing the data in directly
// hits a tesseract.js 7 bug: it names the language after the bytes.)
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
const storedKeys = () => idb("readonly", (s) => s.getAllKeys()).then((k) => new Set(k), () => new Set<IDBValidKey>());

// Which pieces are already on this device, so the sheet can say what it will download.
export async function cachedLangs(): Promise<{ engine: boolean; langs: Set<string> }> {
  const c = await cache();
  const engine = !!(await c?.match(CORE));
  const have = await storedKeys();
  return { engine, langs: new Set(LANGS.filter((l) => have.has(LANG_KEY(l.code))).map((l) => l.code)) };
}

async function download(url: string, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<Blob> {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const total = Number(res.headers.get("content-length")) || 0;
  const chunks: Uint8Array[] = [];
  let done = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done: end, value } = await reader.read();
    if (end) break;
    chunks.push(value);
    done += value.length;
    onProgress(done, total);
  }
  return new Blob(chunks as BlobPart[], { type: res.headers.get("content-type") ?? "application/octet-stream" });
}

async function fetchCached(url: string, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<Blob> {
  const c = await cache();
  const hit = await c?.match(url);
  if (hit) return hit.blob();
  const blob = await download(url, onProgress, signal);
  await c?.put(url, new Response(blob)).catch(() => {});
  return blob;
}

export interface OcrRun {
  pages: number[];
  lang: string;
  signal: AbortSignal;
  onStatus: (text: string) => void;
}

export interface OcrResult {
  pages: number; // pages that got a text layer
  words: number;
  skipped: number; // already had text
}

export async function recognize({ pages, lang, signal, onStatus }: OcrRun): Promise<OcrResult> {
  const tab = get().activeTab;
  const pct = (d: number, t: number) => (t ? ` ${Math.round((d / t) * 100)}%` : "");
  const name = LANGS.find((l) => l.code === lang)?.name ?? lang;

  onStatus("Downloading the text recognition engine…");
  const core = await fetchCached(CORE, (d, t) => onStatus(`Downloading the text recognition engine…${pct(d, t)}`), signal);
  const script = await fetchCached(WORKER, () => {}, signal);
  if (!(await storedKeys()).has(LANG_KEY(lang))) {
    const gz = await download(langUrl(lang), (d, t) => onStatus(`Downloading ${name} language data…${pct(d, t)}`), signal);
    // Stored gzipped; tesseract.js unzips what it reads.
    const bytes = new Uint8Array(await gz.arrayBuffer());
    await idb("readwrite", (s) => s.put(bytes, LANG_KEY(lang)));
  }
  signal.throwIfAborted();

  onStatus("Starting…");
  const urls = [URL.createObjectURL(script), URL.createObjectURL(core)];
  let worker: Worker | null = null;
  const stop = () => void worker?.terminate();
  signal.addEventListener("abort", stop);
  const result: OcrResult = { pages: 0, words: 0, skipped: 0 };
  try {
    worker = await createWorker(lang, 1, {
      workerPath: urls[0],
      // tesseract.js picks a file by URL suffix; the fragment keeps "…js" without changing what loads.
      corePath: `${urls[1]}#core.js`,
      cacheMethod: "readOnly",
      workerBlobURL: true,
    });
    await worker.setParameters(PARAMS as Partial<WorkerParams>);
    const recognizeImage = (image: Uint8Array, options: ReadOptions) =>
      worker!.recognize(image as unknown as ImageLike, options, { blocks: true });
    let turn: Turn = 0;
    for (const [k, i] of pages.entries()) {
      signal.throwIfAborted();
      if (get().activeTab !== tab) throw new Error("Stopped because another document is showing");
      onStatus(pages.length > 1 ? `Reading page ${k + 1} of ${pages.length}…` : "Reading the page…");
      if (!(await engine.scannedPages(i, 1)).length) {
        result.skipped++;
        continue;
      }
      const size = get().info!.pages[i];
      const read = await readPage(recognizeImage, (scale, t) => engine.ocrImage(i, scale, t), size, turn);
      signal.throwIfAborted();
      if (get().activeTab !== tab) throw new Error("Stopped because another document is showing");
      const n = await engine.addTextLayer(i, read.words, read.matrix);
      if (n) {
        turn = read.turn;
        result.pages++;
        result.words += n;
        bumpPages([i]);
        set({ history: await engine.history() });
      }
    }
    return result;
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
    // Also after a stop: the pages read so far keep their text. Contents and Find look again.
    if (result.pages && get().activeTab === tab) {
      textChanged();
      if (get().query) void search(get().query);
    }
    urls.forEach((u) => URL.revokeObjectURL(u));
  }
}
