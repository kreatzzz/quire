// Network access for revocation (OCSP, CRL, CA issuers) and timestamp requests.
// In the browser the worker fetches directly; CORS often blocks these servers,
// and callers degrade to "couldn't check online". In the desktop shell the main
// thread relays requests through its CORS-free native fetch (src/signing/relay.ts)
// over a BroadcastChannel, so nothing has to pass a MessagePort around.

export type Fetcher = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: Uint8Array }) => Promise<Uint8Array>;

const TIMEOUT = 8000;

const direct: Fetcher = async (url, init) => {
  const res = await fetch(url, {
    method: init?.method ?? "GET",
    headers: init?.headers,
    body: init?.body as BodyInit | undefined,
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) throw new Error(`${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};

let channel: BroadcastChannel | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (b: Uint8Array) => void; reject: (e: Error) => void }>();

const relayed: Fetcher = (url, init) => {
  if (!channel) {
    channel = new BroadcastChannel("quire-net");
    channel.onmessage = (e: MessageEvent<{ reply?: number; body?: Uint8Array; error?: string }>) => {
      const w = e.data.reply !== undefined ? waiting.get(e.data.reply) : undefined;
      if (!w) return;
      waiting.delete(e.data.reply!);
      if (e.data.body) w.resolve(e.data.body);
      else w.reject(new Error(e.data.error ?? "failed"));
    };
  }
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    channel!.postMessage({ id, url, ...init });
    setTimeout(() => {
      if (waiting.delete(id)) reject(new Error("timeout"));
    }, TIMEOUT);
  });
};

let override: Fetcher | null = null;
let useRelay = false;

// Tests and other hosts can swap the fetcher.
export const setFetcher = (f: Fetcher | null) => void (override = f);
export const setRelay = (on: boolean) => void (useRelay = on);
export const netFetch: Fetcher = (url, init) => (override ?? (useRelay ? relayed : direct))(url, init);
