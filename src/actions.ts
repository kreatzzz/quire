import { engine } from "./engine/client";
import { markOpen } from "./perf";
import type { OpenResult, Point, Quad, Rect, RGB } from "./engine/types";
import { putFavorite, type Favorite } from "./favorites";
import { refreshAfterHistory } from "./organize/actions";
import { closeWindow, exportFile, isFullscreen, isNative, pickFiles, setFullscreen } from "./native";
import { fileFromHandle, getRecent, patchRecent, putRecent, recentKey, type FileRef, type Recent } from "./recents";
import { verifyOptions } from "./signing/trustPrefs";
import { bumpPages, dropSnapshot, get, set, setFor, swapTab, tabState, textChanged, toast, viewer } from "./store";

// What each tab knows about its file, beside its store fields.
interface TabFile {
  original: ArrayBuffer | null; // the bytes as opened, for signed revisions
  key: string; // recents key, known from the start so a second open focuses this tab
  recent: string | null; // set once the file is in recents
  handle?: FileRef;
  edited?: ArrayBuffer; // unsaved edits, held while a signed version is shown
  locked?: boolean; // opened with a password
}
const files = new Map<number, TabFile>();
let nextTab = 1;
// Each tab keeps its MuPDF document and bytes alive; past this, opening asks to close one.
export const MAX_TABS = 16;
// Recents keys of closed tabs, newest last, for Reopen Closed Tab.
const closed: string[] = [];
// Pages to land on when a file finishes opening (favorites), by recents key.
const jumpOnOpen = new Map<string, number>();

// The recents entry for the active tab; reading position is written back to it.
export let currentRecent: string | null = null;
const TRUST_KEY = "quire:trusted";

export const trustedCerts = (): string[] => JSON.parse(localStorage.getItem(TRUST_KEY) ?? "[]");

const activeFile = () => files.get(get().activeTab ?? -1);
export const isLocked = () => !!activeFile()?.locked;
export const documentBytes = () => activeFile()?.original ?? null;
export const tabRecent = (id: number) => files.get(id)?.recent ?? null;

function reset(name: string) {
  set({
    status: "loading",
    error: null,
    fileName: name,
    info: null,
    hits: [],
    hit: 0,
    query: "",
    scans: null,
    found: null,
    signatures: null,
    selected: null,
    pageRev: {},
    page: 0,
    history: { canUndo: false, canRedo: false, dirty: false },
  });
}

async function finishOpen(res: OpenResult, id = get().activeTab ?? 0) {
  if (res.kind === "password") {
    const f = files.get(id);
    if (f) f.locked = true;
    return setFor(id, { status: "password" });
  }
  const { info } = res;
  setFor(id, (s) => ({ status: "ready", info, docRev: s.docRev + 1, fit: s.fit ?? "width" }));
  // A tab that finished loading in the background verifies when it is shown.
  if (id !== get().activeTab) return;
  document.title = `${get().fileName} — Quire`;
  if (info.hasSignatureFields) void verify();
}

// Opens into a new tab, or shows the tab that already has this file.
// `unsaved`: Quire just made this file, so closing it asks to save.
export async function openFile(file: File | Blob, name = (file as File).name ?? "Untitled.pdf", handle?: FileRef, unsaved = false) {
  const key = recentKey(name, file.size);
  const dup = get().tabs.find((t) => files.get(t.id)?.key === key);
  if (dup) {
    switchTab(dup.id);
    const page = jumpOnOpen.get(key);
    jumpOnOpen.delete(key);
    if (page !== undefined) set({ jump: page, page, restore: null });
    return;
  }
  if (get().tabs.length >= MAX_TABS) return toast(`Close a tab to open more (up to ${MAX_TABS})`, "warn");

  markOpen();
  const id = nextTab++;
  files.set(id, { original: null, key, recent: null, handle });
  set((s) => ({ tabs: [...s.tabs, { id, name, dirty: false }] }));
  show(id, { fileName: name, fit: get().fit ?? "width" });
  try {
    const buf = await file.arrayBuffer();
    const f = files.get(id);
    if (!f) return; // closed while reading
    f.original = buf.slice(0);
    const res = await engine.open(buf, id, unsaved);
    if (!files.has(id)) return void engine.close(id);
    await finishOpen(res, id);
    if (unsaved) setFor(id, (s) => ({ history: { ...s.history, dirty: true } }));
    if (tabState(id)?.status === "ready") void remember(id, name, file.size, handle);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    closeTab(id, true);
    if (get().tabs.length) toast(`Couldn't open “${name}”: ${error}`, "warn");
    else set({ error });
  }
}

// Record the file in recents and, like Sumatra, reopen it where you left off.
async function remember(id: number, name: string, size: number, handle?: FileRef) {
  const key = recentKey(name, size);
  const prev = await getRecent(key);
  const info = tabState(id)?.info;
  const f = files.get(id);
  if (!info || !f) return;
  f.recent = key;
  if (id === get().activeTab) currentRecent = key;
  const want = jumpOnOpen.get(key) ?? prev?.page;
  jumpOnOpen.delete(key);
  if (want && want < info.pageCount) setFor(id, { jump: want, page: want });
  saveSession();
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
  f.handle = entry.handle;
  await putRecent(entry);
  // The worker renders the active document, so only thumbnail a tab that is showing.
  if (!entry.thumb && id === get().activeTab) {
    try {
      const bmp = await engine.render(0, 240 / info.pages[0].width, null);
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext("2d", { willReadFrequently: true })!.drawImage(bmp, 0, 0); // at once (see viewer/paint.ts)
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
    if (file) return await openFile(file, r.name, r.handle);
    toast(`Choose “${r.name}” once more. Quire will remember where it is.`);
    fallback();
  } catch {
    toast(`Couldn't find “${r.name}”. It may have moved.`, "warn");
  }
}

type Picker = (o: object) => Promise<FileSystemFileHandle[]>;
// Prefer the file system picker: it gives a handle, so recents can reopen the file.
export async function pickFile(fallback: () => void | Promise<void>) {
  if (isNative) {
    for (const { file, ref } of await pickFiles()) await openFile(file, file.name, ref);
    return;
  }
  const pick = (window as unknown as { showOpenFilePicker?: Picker }).showOpenFilePicker;
  if (!pick) return fallback();
  try {
    const handles = await pick({ multiple: true, types: [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }] });
    for (const handle of handles) await openFile(await handle.getFile(), handle.name, handle);
  } catch (e) {
    if ((e as Error).name !== "AbortError") return fallback();
  }
}

// ---------- tabs ----------

// Make `id` (or nothing) the shown document: worker, store and file record together.
function show(id: number | null, extra: Parameters<typeof swapTab>[1] = {}) {
  const prev = get().activeTab;
  const searching = get().searching;
  stopPresenting();
  ++searchToken; // a running search belongs to the tab being left
  if (id !== null) void engine.activate(id);
  // Before the swap: store subscribers (reading position) must see the new tab's file.
  currentRecent = id === null ? null : tabRecent(id);
  swapTab(id, extra);
  if (prev !== null && searching) setFor(prev, { searching: false });
  const s = get();
  document.title = s.fileName ? `${s.fileName} — Quire` : "Quire";
  if (s.status === "ready" && s.info?.hasSignatureFields && !s.signatures && !s.verifying) void verify();
  saveSession();
}

export function switchTab(id: number) {
  const s = get();
  if (id !== s.activeTab && s.tabs.some((t) => t.id === id)) show(id);
}

export function cycleTab(dir: 1 | -1) {
  const { tabs, activeTab } = get();
  if (tabs.length < 2) return;
  const i = tabs.findIndex((t) => t.id === activeTab);
  switchTab(tabs[(i + dir + tabs.length) % tabs.length].id);
}

export function moveTab(id: number, to: number) {
  set((s) => {
    const tabs = s.tabs.filter((t) => t.id !== id);
    const tab = s.tabs.find((t) => t.id === id);
    if (tab) tabs.splice(to, 0, tab);
    return { tabs };
  });
  saveSession();
}

// Closing an edited tab asks first, unless `force`.
export function closeTab(id: number, force = false) {
  const st = tabState(id);
  if (!st) return;
  if (!force && st.history.dirty) return void askToSave(id);
  const f = files.get(id);
  if (f?.recent) {
    if (!st.revision) void patchRecent(f.recent, { page: st.page });
    const k = closed.indexOf(f.recent);
    if (k >= 0) closed.splice(k, 1);
    closed.push(f.recent);
  }
  files.delete(id);
  void engine.close(id);
  dropSnapshot(id);
  const { tabs, activeTab } = get();
  const i = tabs.findIndex((t) => t.id === id);
  const rest = tabs.filter((t) => t.id !== id);
  set({ tabs: rest, sheet: null });
  // Like Safari, the tab to the right takes over.
  if (id === activeTab) show(rest[Math.min(i, rest.length - 1)]?.id ?? null);
  else saveSession();
}

async function askToSave(tab: number, quitting?: number[]) {
  switchTab(tab);
  if (get().revision) await closeRevision(); // the edits are in the current version
  set({ sheet: { kind: "close", tab, quitting } });
}

// Closing the window: asks about each edited tab in turn. `answered`: tabs already dealt with.
export function quit(answered: number[] = []) {
  const tab = get().tabs.find((t) => !answered.includes(t.id) && tabState(t.id)?.history.dirty);
  if (tab) void askToSave(tab.id, answered);
  else void closeWindow();
}

export function closeDocument() {
  const id = get().activeTab;
  if (id !== null) closeTab(id);
}

export async function reopenClosedTab(fallback: () => void) {
  const key = closed.pop();
  if (!key) return toast("No closed tabs to reopen");
  const r = await getRecent(key);
  if (r) await openRecent(r, fallback);
}

// ---------- session ----------

const SESSION_KEY = "quire:session";
export interface Session {
  files: string[]; // recents keys in tab order
  active: string | null;
}

function saveSession() {
  const { tabs, activeTab } = get();
  // Only tabs with a file handle can be reopened later.
  const keys = tabs.filter((t) => files.get(t.id)?.handle).map((t) => tabRecent(t.id));
  const session: Session = { files: keys.filter((k): k is string => !!k), active: activeTab === null ? null : tabRecent(activeTab) };
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* storage may be full or blocked */
  }
}

export function lastSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null") as Session | null;
    return s?.files.length ? s : null;
  } catch {
    return null;
  }
}

// Reopen last session's tabs from their file handles (Chromium keeps them).
export async function restoreSession(session: Session) {
  let missing = 0;
  for (const key of session.files) {
    const r = await getRecent(key);
    const file = r?.handle ? await fileFromHandle(r.handle).catch(() => null) : null;
    if (r && file) await openFile(file, r.name, r.handle);
    else missing++;
  }
  const active = get().tabs.find((t) => tabRecent(t.id) === session.active);
  if (active) switchTab(active.id);
  if (missing) toast(`${missing} document${missing > 1 ? "s" : ""} couldn't be reopened`, "warn");
}

// ---------- favorites ----------

export async function addFavorite(title = "") {
  const { info, page, fileName } = get();
  const f = activeFile();
  if (!info || !f?.recent) return toast("Open a document first");
  const fav: Favorite = {
    id: `${f.recent}#${page}`,
    file: f.recent,
    name: fileName,
    page,
    label: info.pages[page]?.label ?? String(page + 1),
    title: title.trim(),
    createdAt: Date.now(),
    handle: f.handle,
  };
  await putFavorite(fav);
  toast("Added to Favorites", "ok");
}

// Go to a favorite: in its tab if open, else reopen the file through its handle.
export async function openFavorite(fav: Favorite, pick: () => void) {
  const tab = get().tabs.find((t) => tabRecent(t.id) === fav.file || files.get(t.id)?.key === fav.file);
  if (tab && tab.id === get().activeTab) return viewer.scrollTo(fav.page);
  jumpOnOpen.set(fav.file, fav.page);
  if (tab) {
    switchTab(tab.id);
    jumpOnOpen.delete(fav.file);
    return set({ jump: fav.page, page: fav.page, restore: null });
  }
  const handle = fav.handle ?? (await getRecent(fav.file))?.handle;
  const file = handle ? await fileFromHandle(handle).catch(() => null) : null;
  if (handle && file) return openFile(file, fav.name, handle);
  toast(`Choose “${fav.name}” to open this favorite`);
  pick();
}

// ---------- presentation & full screen ----------

let beforePresent: { zoom: number; fit: ReturnType<typeof get>["fit"]; panel: ReturnType<typeof get>["panel"] } | null = null;

export function present() {
  const s = get();
  if (s.presenting || s.status !== "ready") return;
  beforePresent = { zoom: s.zoom, fit: s.fit, panel: s.panel };
  set({ presenting: true, panel: null, textSel: null, selected: null, viewMenu: null });
  void setFullscreen(true);
}

export function stopPresenting() {
  if (!get().presenting) return;
  set({ presenting: false, ...(beforePresent ?? {}) });
  beforePresent = null;
  void setFullscreen(false);
}

export const toggleFullscreen = async () => setFullscreen(!(await isFullscreen()));

export async function unlock(password: string) {
  const res = await engine.authenticate(password);
  if (res.kind === "password") toast("That password didn't work", "warn");
  await finishOpen(res);
}

// Open the exact bytes a signature covered: what the signer saw.
export async function openRevision(length: number, label: string) {
  const f = activeFile();
  if (!f?.original) return;
  const { fileName, history, revision } = get();
  if (history.dirty && !revision) f.edited = (await engine.save(false)).slice().buffer as ArrayBuffer;
  reset(fileName);
  // Still unsaved, so closing the tab asks. The edits come back with the current version.
  set((s) => ({ revision: { length, label }, history: { ...s.history, dirty: !!f.edited } }));
  await finishOpen(await engine.open(f.original.slice(0, length)));
}

export async function closeRevision() {
  const f = activeFile();
  if (!f?.original) return;
  const { edited } = f;
  f.edited = undefined;
  reset(get().fileName);
  set((s) => ({ revision: null, history: { ...s.history, dirty: !!edited } }));
  await finishOpen(await engine.open(edited ?? f.original.slice(0), undefined, !!edited));
}

// ---------- search ----------

let searchToken = 0;
// `jump`: scroll to the first match.
export async function search(query: string, jump = true) {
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
      if (first && jump) viewer.scrollTo(hits[0].page, hits[0].quads[0][1] - 80);
    }
    // Note whether some pages are only pictures, so the Find panel can say what it missed.
    if (get().scans === null) {
      const scans = await engine.scannedPages(from, step);
      if (token !== searchToken) return;
      if (scans.length) set({ scans: true });
    }
  }
  if (token === searchToken) set((s) => ({ searching: false, scans: s.scans ?? false }));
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
  // The result belongs to the tab that asked, even if another is showing by then.
  const id = get().activeTab ?? 0;
  setFor(id, { verifying: true });
  try {
    const opts = await verifyOptions();
    // The worker checks whichever document is active. If another tab took over while the
    // options loaded, leave this one unchecked; showing it again starts a fresh check.
    if (get().activeTab !== id) return;
    const signatures = await engine.signatures(opts);
    setFor(id, { signatures });
  } catch (e) {
    toast(`Couldn't check signatures: ${e instanceof Error ? e.message : e}`, "warn");
  } finally {
    setFor(id, { verifying: false });
  }
}

// Swap in new bytes for the active tab (after a digital signature is added),
// keeping its name and page. The new bytes are unsaved until the user saves.
export async function replaceDocument(data: Uint8Array) {
  const f = activeFile();
  if (!f) return;
  const buf = data.slice().buffer;
  f.original = buf.slice(0);
  const { fileName, page } = get();
  reset(fileName);
  set({ revision: null });
  await finishOpen(await engine.open(buf, undefined, true));
  set((s) => ({ jump: page, page, history: { ...s.history, dirty: true } }));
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
  if (kind === "Redact") showRedactions();
}

export async function addRedactRect(page: number, rect: Rect) {
  if (!guard()) return;
  await engine.addRedactRect(page, rect);
  await afterEdit([page]);
  showRedactions();
}

// A mark removes nothing until it is applied. The panel says so and has the button.
const showRedactions = () => set({ panel: "annotations" });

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
  if (pages.length) textChanged();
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
  await refreshAfterHistory();
}

export async function redo() {
  await engine.redo();
  await afterEdit("all");
  await refreshAfterHistory();
}

// Resolves false when nothing was written: no document, the picker was cancelled, or it failed.
export async function save(flatten = false): Promise<boolean> {
  const { fileName, info, revision } = get();
  if (!info) return false;
  // A flattened copy or an earlier signed version isn't the document being edited.
  const saved = async () => {
    if (flatten || revision) return;
    await engine.markSaved();
    set({ history: await engine.history() });
  };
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
      await saved();
      return true;
    } catch (e) {
      if ((e as DOMException).name === "AbortError") return false;
      if (isNative) {
        console.warn("Save failed", e);
        toast("Couldn't save there. Try another folder.", "warn");
        return false;
      }
    }
  }
  await exportFile(blob, name);
  await saved();
  return true;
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
