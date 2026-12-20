import { engine } from "./engine/client";
import type { OpenResult, Point, Quad, Rect, RGB } from "./engine/types";
import { fileFromHandle, getRecent, putRecent, recentKey, type Recent } from "./recents";
import { bumpPages, get, set, toast, viewer } from "./store";

let original: ArrayBuffer | null = null;
// The recents entry for the open file; reading position is written back to it.
export let currentRecent: string | null = null;
const TRUST_KEY = "quire:trusted";

export const trustedCerts = (): string[] => JSON.parse(localStorage.getItem(TRUST_KEY) ?? "[]");

function reset(name: string) {
  set({
    status: "loading",
    error: null,
    fileName: name,
    info: null,
    hits: [],
    hit: 0,
    query: "",
    signatures: null,
    selected: null,
    pageRev: {},
    page: 0,
    history: { canUndo: false, canRedo: false, dirty: false },
  });
}

async function finishOpen(res: OpenResult) {
  if (res.kind === "password") {
    set({ status: "password" });
    return;
  }
  const { info } = res;
  set((s) => ({ status: "ready", info, docRev: s.docRev + 1, fit: s.fit ?? "width" }));
  document.title = `${get().fileName} — Quire`;
  if (info.hasSignatureFields) void verify();
}

export async function openFile(file: File | Blob, name = (file as File).name ?? "Untitled.pdf", handle?: FileSystemFileHandle) {
  reset(name);
  currentRecent = null;
  try {
    const buf = await file.arrayBuffer();
    original = buf.slice(0);
    set({ revision: null });
    await finishOpen(await engine.open(buf));
    if (get().status === "ready") void remember(name, file.size, handle);
  } catch (e) {
    set({ status: "error", error: e instanceof Error ? e.message : String(e) });
  }
}

// Record the file in recents and, like Sumatra, reopen it where you left off.
async function remember(name: string, size: number, handle?: FileSystemFileHandle) {
  const key = recentKey(name, size);
  const prev = await getRecent(key);
  const info = get().info!;
  currentRecent = key;
  if (prev?.page && prev.page < info.pageCount) set({ jump: prev.page, page: prev.page });
  const entry: Recent = {
    key,
    name,
    size,
    openedAt: Date.now(),
    page: prev?.page ?? 0,
    pageCount: info.pageCount,
    thumb: prev?.thumb,
    handle: handle ?? prev?.handle,
  };
  await putRecent(entry);
  if (!entry.thumb) {
    try {
      const bmp = await engine.render(0, 240 / info.pages[0].width, null);
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext("2d")!.drawImage(bmp, 0, 0);
      bmp.close();
      await putRecent({ ...entry, thumb: await c.convertToBlob({ type: "image/jpeg", quality: 0.8 }) });
    } catch {
      /* a thumbnail is optional */
    }
  }
}

export async function openRecent(r: Recent, fallback: () => void) {
  if (!r.handle) return fallback();
  try {
    const file = await fileFromHandle(r.handle);
    if (file) return void openFile(file, r.name, r.handle);
  } catch {
    toast(`Couldn't find “${r.name}”. It may have moved.`, "warn");
  }
}

type Picker = (o: object) => Promise<FileSystemFileHandle[]>;
// Prefer the file system picker: it gives a handle, so recents can reopen the file.
export async function pickFile(fallback: () => void) {
  const pick = (window as unknown as { showOpenFilePicker?: Picker }).showOpenFilePicker;
  if (!pick) return fallback();
  try {
    const [handle] = await pick({ types: [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }] });
    await openFile(await handle.getFile(), handle.name, handle);
  } catch (e) {
    if ((e as Error).name !== "AbortError") fallback();
  }
}

// ---------- presentation & full screen ----------

let beforePresent: { zoom: number; fit: ReturnType<typeof get>["fit"]; panel: ReturnType<typeof get>["panel"] } | null = null;

export function present() {
  const s = get();
  if (s.presenting || s.status !== "ready") return;
  beforePresent = { zoom: s.zoom, fit: s.fit, panel: s.panel };
  set({ presenting: true, panel: null, textSel: null, selected: null, viewMenu: false });
  void document.documentElement.requestFullscreen?.().catch(() => {});
}

export function stopPresenting() {
  if (!get().presenting) return;
  set({ presenting: false, ...(beforePresent ?? {}) });
  beforePresent = null;
  if (document.fullscreenElement) void document.exitFullscreen();
}

export function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => {});
}

export async function unlock(password: string) {
  const res = await engine.authenticate(password);
  if (res.kind === "password") toast("That password didn't work", "warn");
  await finishOpen(res);
}

// Open the exact bytes a signature covered: what the signer saw.
export async function openRevision(length: number, label: string) {
  if (!original) return;
  const name = get().fileName;
  reset(name);
  set({ revision: { length, label } });
  await finishOpen(await engine.open(original.slice(0, length)));
}

export async function closeRevision() {
  if (!original) return;
  const name = get().fileName;
  reset(name);
  set({ revision: null });
  await finishOpen(await engine.open(original.slice(0)));
}

export function closeDocument() {
  original = null;
  currentRecent = null;
  stopPresenting();
  set({ status: "empty", info: null, fileName: "", signatures: null, revision: null, panel: null });
  document.title = "Quire";
}

// ---------- search ----------

let searchToken = 0;
export async function search(query: string) {
  const token = ++searchToken;
  set({ query, hits: [], hit: 0, searching: !!query });
  const info = get().info;
  if (!query.trim() || !info) return;
  const step = 16;
  for (let from = 0; from < info.pageCount; from += step) {
    const hits = await engine.search(query, from, step);
    if (token !== searchToken) return;
    if (hits.length) {
      const first = get().hits.length === 0;
      set((s) => ({ hits: [...s.hits, ...hits] }));
      if (first) viewer.scrollTo(hits[0].page, hits[0].quads[0][1] - 80);
    }
  }
  if (token === searchToken) set({ searching: false });
}

export function stepHit(dir: 1 | -1) {
  const { hits, hit } = get();
  if (!hits.length) return;
  const next = (hit + dir + hits.length) % hits.length;
  set({ hit: next });
  const h = hits[next];
  viewer.scrollTo(h.page, h.quads[0][1] - 80);
}

// ---------- signatures ----------

export async function verify() {
  set({ verifying: true });
  try {
    const signatures = await engine.signatures(trustedCerts());
    set({ signatures });
  } catch (e) {
    toast(`Couldn't check signatures: ${e instanceof Error ? e.message : e}`, "warn");
  } finally {
    set({ verifying: false });
  }
}

export function trustCertificate(der: string) {
  const list = trustedCerts();
  if (!list.includes(der)) localStorage.setItem(TRUST_KEY, JSON.stringify([...list, der]));
  toast("Added to your trusted certificates", "ok");
  void verify();
}

export function untrustCertificate(der: string) {
  localStorage.setItem(TRUST_KEY, JSON.stringify(trustedCerts().filter((d) => d !== der)));
  void verify();
}

// ---------- editing ----------

async function afterEdit(pages: number[] | "all") {
  if (pages === "all") set((s) => ({ docRev: s.docRev + 1 }));
  else bumpPages(pages);
  set({ history: await engine.history() });
}

function guard() {
  if (get().revision) {
    toast("This is a signed revision. Return to the current version to edit.", "warn");
    return false;
  }
  if (get().info?.permissions.annotate === false) {
    toast("This document doesn't allow annotations", "warn");
    return false;
  }
  return true;
}

export async function addMarkup(page: number, kind: "Highlight" | "Underline" | "StrikeOut" | "Redact", quads: Quad[], color?: RGB) {
  if (!guard() || !quads.length) return;
  await engine.addMarkup(page, kind, quads, color ?? get().color);
  await afterEdit([page]);
}

export async function addRedactRect(page: number, rect: Rect) {
  if (!guard()) return;
  await engine.addRedactRect(page, rect);
  await afterEdit([page]);
}

export async function addNote(page: number, at: Point, text = "") {
  if (!guard()) return;
  const index = await engine.addNote(page, at, text, localStorage.getItem("quire:author") ?? "");
  await afterEdit([page]);
  set({ selected: { page, index }, tool: "select" });
}

export async function addInk(page: number, strokes: Point[][], color: RGB, width: number, label?: string) {
  if (!guard()) return;
  await engine.addInk(page, strokes, color, width, label);
  await afterEdit([page]);
}

export async function updateAnnot(page: number, index: number, patch: { contents?: string; color?: RGB }) {
  await engine.updateAnnot(page, index, patch);
  await afterEdit([page]);
}

export async function deleteAnnot(page: number, index: number) {
  await engine.deleteAnnot(page, index);
  set({ selected: null });
  await afterEdit([page]);
}

export async function applyRedactions() {
  const pages = await engine.applyRedactions();
  await afterEdit(pages);
  toast(pages.length ? `Redacted content removed from ${pages.length} page${pages.length > 1 ? "s" : ""}` : "Nothing marked for redaction");
}

export async function setWidget(page: number, index: number, value: string | null) {
  if (get().revision) return;
  await engine.setWidget(page, index, value);
  await afterEdit([page]);
}

export async function undo() {
  await engine.undo();
  set({ selected: null });
  await afterEdit("all");
}

export async function redo() {
  await engine.redo();
  await afterEdit("all");
}

export async function save(flatten = false) {
  const { fileName, info } = get();
  if (!info) return;
  const data = await engine.save(flatten);
  const blob = new Blob([data as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
  const name = flatten ? fileName.replace(/\.pdf$/i, "") + " (flattened).pdf" : fileName;
  // Save over the file when the browser lets us, otherwise download.
  const picker = (window as unknown as { showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle> }).showSaveFilePicker;
  if (picker) {
    try {
      const handle = await picker({ suggestedName: name, types: [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }] });
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
      toast("Saved", "ok");
      set({ history: await engine.history() });
      return;
    } catch (e) {
      if ((e as DOMException).name === "AbortError") return;
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function print() {
  const { info } = get();
  if (!info) return;
  const data = await engine.save(false);
  const url = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
  // The browser's own PDF printer handles pagination and printer dialogs.
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0";
  frame.src = url;
  frame.onload = () => {
    frame.contentWindow?.print();
    setTimeout(() => {
      frame.remove();
      URL.revokeObjectURL(url);
    }, 60_000);
  };
  document.body.append(frame);
}
