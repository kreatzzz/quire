// Recently opened files, kept in IndexedDB so file handles survive reloads.
// Like Sumatra, each entry also remembers where you were reading.

import { isNative, readFile } from "./native";

// How to reach a file again: a browser's handle, or a path in the desktop app. (The Windows
// web view has handles too, but asks for permission each time one is used again.)
export type FileRef = FileSystemFileHandle | { path: string };

export interface Recent {
  key: string; // name + size: stable enough to recognise the same file again
  name: string;
  size: number;
  openedAt: number;
  page: number;
  pageCount: number;
  thumb?: Blob;
  handle?: FileRef;
}

const DB = "quire";
const STORE = "recents";
const LIMIT = 12;

let dbp: Promise<IDBDatabase> | null = null;
function db() {
  dbp ??= new Promise((resolve, reject) => {
    // v2 adds favorites (src/favorites.ts) next to recents.
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: "key" });
      if (!d.objectStoreNames.contains("favorites")) d.createObjectStore("favorites", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

export function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>, store = STORE): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(d.transaction(store, mode).objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const recentKey = (name: string, size: number) => `${name}:${size}`;

export async function listRecents(): Promise<Recent[]> {
  try {
    const all = await tx<Recent[]>("readonly", (s) => s.getAll());
    return all.sort((a, b) => b.openedAt - a.openedAt);
  } catch {
    return [];
  }
}

export async function getRecent(key: string): Promise<Recent | undefined> {
  try {
    return await tx<Recent | undefined>("readonly", (s) => s.get(key));
  } catch {
    return undefined;
  }
}

export async function putRecent(r: Recent) {
  try {
    await tx("readwrite", (s) => s.put(r));
    const all = await listRecents();
    for (const old of all.slice(LIMIT)) await tx("readwrite", (s) => s.delete(old.key));
  } catch {
    // Private windows may refuse IndexedDB; recents are a convenience.
  }
}

export async function patchRecent(key: string, patch: Partial<Recent>) {
  const r = await getRecent(key);
  if (r) await putRecent({ ...r, ...patch });
}

export async function removeRecent(key: string) {
  try {
    await tx("readwrite", (s) => s.delete(key));
  } catch {
    /* ignore */
  }
}

// Null when the file has to be chosen again. A stored handle needs permission after a reload.
export async function fileFromHandle(ref: FileRef): Promise<File | null> {
  if ("path" in ref) return readFile(ref.path);
  if (isNative) return null;
  type Perm = { queryPermission?: (o: object) => Promise<string>; requestPermission?: (o: object) => Promise<string> };
  const h = ref as FileSystemFileHandle & Perm;
  const opts = { mode: "read" };
  if (h.queryPermission && (await h.queryPermission(opts)) !== "granted") {
    if (!h.requestPermission || (await h.requestPermission(opts)) !== "granted") return null;
  }
  return h.getFile();
}
