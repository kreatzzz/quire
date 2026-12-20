// Main-thread side of src/engine/net.ts: answers the worker's network requests
// with the desktop shell's CORS-free fetch. Installed only inside the shell.

import { fetch as nativeFetch, isNative } from "../native";

let installed = false;

export function installRelay(): boolean {
  if (!isNative) return false;
  if (installed) return true;
  installed = true;
  const ch = new BroadcastChannel("quire-net");
  ch.onmessage = async (e: MessageEvent<{ id?: number; url: string; method?: string; headers?: Record<string, string>; body?: Uint8Array }>) => {
    const { id, url, method, headers, body } = e.data;
    if (id === undefined) return;
    try {
      const res = await nativeFetch(url, { method: method ?? "GET", headers, body: body as BodyInit | undefined });
      if (!res.ok) throw new Error(String(res.status));
      ch.postMessage({ reply: id, body: new Uint8Array(await res.arrayBuffer()) });
    } catch (err) {
      ch.postMessage({ reply: id, error: err instanceof Error ? err.message : String(err) });
    }
  };
  return true;
}
