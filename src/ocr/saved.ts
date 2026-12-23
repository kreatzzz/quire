// Recognised text, kept on this device so a scan is read only once. Filed under the
// document's hash and the language; the documents used longest ago are dropped first.
import type { PageText } from "./page";

const LIMIT = 40; // documents, about 0.5 MB each for a book
const [DOCS, PAGES] = ["docs", "pages"];

let opened: Promise<IDBDatabase> | null = null;
const db = () =>
  (opened ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("quire-text", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(DOCS); // key → when it was last used
      req.result.createObjectStore(PAGES); // [key, page] → PageText
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));

async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction(store, mode).objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
const pagesOf = (key: string) => IDBKeyRange.bound([key, 0], [key, Infinity]);

export async function fileKey(bytes: ArrayBuffer, lang: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `${[...hash.subarray(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("")}:${lang}`;
}

// Every page read before, and a note that the document is in use. Private windows may refuse
// IndexedDB: then scans are simply read again.
export async function savedPages(key: string): Promise<[number, PageText][]> {
  try {
    const [keys, pages] = await Promise.all([run(PAGES, "readonly", (s) => s.getAllKeys(pagesOf(key))), run(PAGES, "readonly", (s) => s.getAll(pagesOf(key)))]);
    await run(DOCS, "readwrite", (s) => s.put(Date.now(), key));
    const [docs, used] = await Promise.all([run(DOCS, "readonly", (s) => s.getAllKeys()), run(DOCS, "readonly", (s) => s.getAll())]);
    const oldest = docs.map((d, i) => [String(d), used[i] as number] as const).sort((a, b) => b[1] - a[1]);
    for (const [old] of oldest.slice(LIMIT)) {
      await run(PAGES, "readwrite", (s) => s.delete(pagesOf(old)));
      await run(DOCS, "readwrite", (s) => s.delete(old));
    }
    return keys.map((k, i) => [(k as [string, number])[1], pages[i] as PageText]);
  } catch {
    return [];
  }
}

export const savePage = (key: string, page: number, text: PageText) => run(PAGES, "readwrite", (s) => s.put(text, [key, page])).catch(() => {});
