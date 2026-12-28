// Page organizer actions: every page edit is one journal step, so the existing
// undo and redo cover it. Each refreshes page info, outline and search for the tab.
// actions.ts imports this module too; both sides only call each other at run time.
import { openFile, search } from "../actions";
import { engine } from "../engine/client";
import type { DocInfo, Rect } from "../engine/types";
import { get, set, textChanged, toast, viewer } from "../store";
import type { Structure } from "./engine";
import { baseName, cleanName, pdfBlob, pickPdfs, saveMany } from "./files";
import { getOrg, setOrg, targetPages, type OrganizeSheet } from "./state";

// Structure key per tab, to tell whether an undo moved pages.
const keys = new Map<number, string>();
// Tabs whose "this will invalidate signatures" warning was accepted.
const acknowledged = new Set<number>();

// How thumbnails moved in the last edit: map[new index] = old index, or -1 for a new page.
// The Pages panel reads it to animate thumbnails to their new places.
export let lastMove: { info: DocInfo; map: number[] } | null = null;

const afterLayout = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

// Take a new page structure into the store. `focus` is a page to bring into view.
function adopt(s: Structure, opts: { map?: number[]; focus?: number; selection?: number[] } = {}) {
  const id = get().activeTab;
  if (id === null) return;
  const changed = keys.get(id) !== s.key;
  keys.set(id, s.key);
  const n = s.info.pageCount;
  if (changed) {
    lastMove = opts.map ? { info: s.info, map: opts.map } : null;
    set((st) => ({
      info: s.info,
      docRev: st.docRev + 1,
      hits: [],
      hit: 0,
      selected: null,
      textSel: null,
      page: Math.min(opts.focus ?? st.page, n - 1),
    }));
    textChanged();
    // Search results point at old page numbers; look again.
    const q = get().query;
    if (q) void search(q);
  }
  const selection = (opts.selection ?? getOrg().selection).filter((i) => i < n);
  setOrg({ selection, anchor: selection[0] ?? null });
  const focus = opts.focus;
  if (focus !== undefined) afterLayout(() => viewer.scrollTo(Math.min(focus, n - 1)));
}

// Undo and redo call this: the step may have been a page edit.
export async function refreshAfterHistory() {
  if (!get().info) return;
  textChanged(); // the step may have changed what the pages say
  try {
    adopt(await engine.refreshInfo());
  } catch {
    /* not a PDF: nothing to re-read */
  }
}

export function confirmSheet(sheet: Omit<Extract<OrganizeSheet, { kind: "confirm" }>, "kind" | "resolve">): Promise<boolean> {
  const prev = getOrg().sheet;
  if (prev?.kind === "confirm") prev.resolve(false);
  return new Promise((resolve) => setOrg({ sheet: { kind: "confirm", ...sheet, resolve } }));
}

// Page edits rewrite what signers signed; say so once per tab before the first one.
export async function allowed(): Promise<boolean> {
  const s = get();
  if (s.status !== "ready" || !s.info || s.activeTab === null) return false;
  if (s.revision) {
    toast("This is a signed revision. Return to the current version to edit.", "warn");
    return false;
  }
  if (s.info.permissions.edit === false) {
    toast("This document doesn't allow page changes", "warn");
    return false;
  }
  const signed = s.signatures?.length ?? (s.verifying ? -1 : 0);
  if (!signed || acknowledged.has(s.activeTab)) return true;
  const ok = await confirmSheet({
    title: signed > 0 ? `This will invalidate ${plural(signed, "signature")}` : "This will invalidate the signatures",
    body: "Changing pages changes what was signed. Once you save, the signatures will no longer verify.",
    action: "Continue",
  });
  if (ok) acknowledged.add(s.activeTab);
  return ok;
}

export async function run(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    toast(`Couldn't change pages: ${e instanceof Error ? e.message : e}`, "warn");
  }
  set({ history: await engine.history() });
}

const sorted = (pages: number[]) => [...new Set(pages)].sort((a, b) => a - b);

export async function rotatePages(delta: 90 | -90, pages = targetPages()) {
  if (!(await allowed())) return;
  await run(async () => adopt(await engine.rotatePages(pages, delta)));
}

export async function deletePages(pages = targetPages()) {
  const n = get().info?.pageCount ?? 0;
  const list = sorted(pages);
  if (list.length >= n) return toast("A document needs at least one page");
  if (list.length >= 5) {
    const ok = await confirmSheet({ title: `Delete ${plural(list.length, "page")}?`, body: "You can undo this until you close the document.", action: "Delete" });
    if (!ok) return;
  }
  if (!(await allowed())) return;
  const gone = new Set(list);
  await run(async () =>
    adopt(await engine.deletePages(list), {
      map: range(n).filter((i) => !gone.has(i)),
      selection: [],
      focus: Math.min(list[0], n - list.length - 1),
    }),
  );
}

export async function duplicatePages(pages = targetPages()) {
  if (!(await allowed())) return;
  const list = sorted(pages);
  const n = get().info?.pageCount ?? 0;
  const map: number[] = [];
  for (let i = 0; i < n; i++) map.push(i, ...(list.includes(i) ? [-1] : []));
  await run(async () => adopt(await engine.duplicatePages(list), { map, selection: list.map((p, k) => p + k + 1) }));
}

// Move `pages` so they sit before the page now at index `to` (pageCount = the end).
export async function movePages(pages: number[], to: number) {
  const n = get().info?.pageCount ?? 0;
  const list = sorted(pages);
  const moving = new Set(list);
  const rest = range(n).filter((i) => !moving.has(i));
  const at = rest.filter((i) => i < to).length;
  const order = [...rest.slice(0, at), ...list, ...rest.slice(at)];
  if (order.every((v, i) => v === i)) return;
  if (!(await allowed())) return;
  await run(async () =>
    adopt(await engine.movePages(order), { map: order, selection: list.map((_, k) => at + k), focus: at }),
  );
}

// A blank page after `after`, the size of that page.
export async function insertBlank(after = Math.max(...targetPages())) {
  const info = get().info;
  if (!info || !(await allowed())) return;
  const { width, height } = info.pages[Math.max(0, Math.min(after, info.pageCount - 1))];
  const at = after + 1;
  const map = range(info.pageCount);
  map.splice(at, 0, -1);
  await run(async () => adopt(await engine.insertBlank(at, width, height), { map, selection: [at], focus: at }));
}

// Pick a PDF and put all its pages after `after`.
export async function insertFromFile(after = Math.max(...targetPages())) {
  if (!get().info) return;
  const [file] = await pickPdfs(false);
  if (!file || !(await allowed())) return;
  const n = get().info!.pageCount;
  const at = Math.min(after + 1, n);
  await run(async () => {
    const r = await engine.insertPdf(await file.arrayBuffer(), at).catch((e: Error) => {
      throw new Error(e.message === "password" ? `“${file.name}” is password-protected` : e.message);
    });
    const map = range(n);
    map.splice(at, 0, ...new Array<number>(r.added).fill(-1));
    adopt(r, { map, selection: range(r.added).map((k) => at + k), focus: at });
    toast(`Inserted ${plural(r.added, "page")} from “${baseName(file.name)}”`, "ok");
  });
}

// `rect` in page space of each page, or null to remove the crop.
export async function cropPages(pages: number[], rect: Rect | null) {
  if (!(await allowed())) return;
  await run(async () => adopt(await engine.cropPages(pages, rect), { focus: get().page }));
}

// Page labels for names: "3", "2–4" or "5 pages".
function describePages(pages: number[]): string {
  const info = get().info!;
  const l = sorted(pages);
  const label = (i: number) => info.pages[i]?.label ?? String(i + 1);
  if (l.length === 1) return `page ${label(l[0])}`;
  const contiguous = l.every((v, k) => k === 0 || v === l[k - 1] + 1);
  return contiguous ? `pages ${label(l[0])}–${label(l[l.length - 1])}` : plural(l.length, "page");
}

// The selected pages as a new document in a new tab.
export async function extractPages(pages = targetPages()) {
  const { info, fileName } = get();
  if (!info) return;
  try {
    const data = await engine.extractPages(pages);
    const name = `${baseName(fileName)} (${describePages(pages)}).pdf`;
    await openFile(new File([data as Uint8Array<ArrayBuffer>], cleanName(name.replace(/\.pdf$/, "")) + ".pdf", { type: "application/pdf" }), undefined, undefined, true);
  } catch (e) {
    toast(`Couldn't extract pages: ${e instanceof Error ? e.message : e}`, "warn");
  }
}

// One PDF from several, opened in a new tab.
export async function combineFiles(files: File[]): Promise<boolean> {
  try {
    const data = await engine.combine(await Promise.all(files.map(async (f) => ({ name: f.name, data: await f.arrayBuffer() }))));
    await openFile(new File([data as Uint8Array<ArrayBuffer>], `${cleanName(baseName(files[0].name))} (combined).pdf`, { type: "application/pdf" }), undefined, undefined, true);
    return true;
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), "warn");
    return false;
  }
}

export async function splitDocument(parts: { name: string; pages: number[] }[]): Promise<boolean> {
  const datas = await engine.splitPages(parts.map((p) => p.pages));
  let where: string | null;
  try {
    where = await saveMany(parts.map((p, k) => ({ name: `${cleanName(p.name)}.pdf`, data: async () => pdfBlob(datas[k]) })));
  } catch {
    toast("Couldn't save every file there. Try another folder.", "warn");
    return false;
  }
  if (where === null) return false;
  toast(`Saved ${plural(parts.length, "file")} to ${where}`, "ok");
  return true;
}

export const openCombine = async () => {
  const files = await pickPdfs(true);
  if (files.length) setOrg({ sheet: { kind: "combine", files } });
};
export const openSplit = () => get().info && setOrg({ sheet: { kind: "split" } });
export const openOptimize = () => get().info && setOrg({ sheet: { kind: "optimize" } });
export const startCrop = (page = get().page) => {
  if (!get().info) return;
  setOrg({ crop: { page } });
  viewer.scrollTo(page);
};
