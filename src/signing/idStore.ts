// Digital IDs on this device, in IndexedDB. The private key is a WebCrypto
// CryptoKey stored as is: IndexedDB keeps non-extractable keys usable for
// signing without ever exposing their bytes.

export interface DigitalId {
  id: string;
  name: string;
  email?: string;
  org?: string;
  issuer: string;
  selfSigned: boolean;
  notAfter: number;
  chain: string[]; // base64 DER, signer first
  keyAlg: "RSA" | "EC";
  key: CryptoKey;
  createdAt: number;
  origin: "created" | "imported";
}

let dbp: Promise<IDBDatabase> | null = null;
function db() {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("quire-signing", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("ids", { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(d.transaction("ids", mode).objectStore("ids"));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export async function listIds(): Promise<DigitalId[]> {
  try {
    return ((await tx("readonly", (s) => s.getAll())) as DigitalId[]).sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return []; // private browsing or storage blocked
  }
}

export const putId = (id: DigitalId) => tx("readwrite", (s) => s.put(id));
export const deleteId = (id: string) => tx("readwrite", (s) => s.delete(id));
