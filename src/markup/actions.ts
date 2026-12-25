// UI actions for markup and comment threads. Each edit is one journal step,
// so the existing undo / redo covers it.
import { exportFile } from "../native";
import { engine } from "../engine/client";
import type { ShapeKind, ReviewState } from "../engine/markup";
import type { Point, Rect, RGB } from "../engine/types";
import { bumpPages, get, set, toast } from "../store";
import { author, markupPrefs } from "./prefs";
import { stampSpec, stampsByName } from "./stamps";

async function refresh(pages: number[]) {
  bumpPages(pages);
  set({ history: await engine.history() });
}

function guard() {
  const s = get();
  if (s.revision) return void toast("This is a signed revision. Return to the current version to edit.", "warn"), false;
  if (s.info?.permissions.annotate === false) return void toast("This document doesn't allow annotations", "warn"), false;
  return true;
}

// Select what was just made, like Preview, so it can be adjusted straight away.
const select = (page: number, index: number) => set({ selected: { page, index }, tool: "select", textSel: null });

export async function addShape(page: number, kind: ShapeKind, a: Point, b: Point) {
  if (!guard()) return;
  const { stroke, width } = markupPrefs();
  const index = await engine.addShape(page, kind, a, b, stroke, width, author());
  await refresh([page]);
  select(page, index);
}

export async function addTextBox(page: number, at: Point) {
  if (!guard()) return;
  const { text, fontSize } = markupPrefs();
  const index = await engine.addTextBox(page, at, "Text", fontSize, text, author());
  await refresh([page]);
  select(page, index);
}

export async function addStamp(page: number, center: Point) {
  if (!guard()) return;
  const index = await engine.addStamp(page, center, stampSpec(markupPrefs().stamp, author()), author());
  await refresh([page]);
  select(page, index);
}

export async function moveAnnot(page: number, index: number, dx: number, dy: number) {
  await engine.moveAnnot(page, index, dx, dy);
  await refresh([page]);
}

export async function resizeAnnot(page: number, index: number, rect: Rect) {
  await engine.resizeAnnot(page, index, rect);
  await refresh([page]);
}

export async function styleAnnot(page: number, index: number, s: { color?: RGB; width?: number; fontSize?: number; contents?: string }) {
  await engine.styleAnnot(page, index, s);
  await refresh([page]);
}

export async function deleteThread(page: number, index: number) {
  await engine.deleteThread(page, index);
  set({ selected: null });
  await refresh([page]);
}

export async function reply(page: number, index: number, text: string) {
  if (!text.trim() || !guard()) return;
  await engine.reply(page, index, text.trim(), author());
  await refresh([page]);
}

export async function setStatus(page: number, index: number, state: ReviewState) {
  if (!guard()) return;
  await engine.setStatus(page, index, state, author());
  await refresh([page]);
}

export async function editReply(page: number, obj: number, text: string) {
  await engine.editReply(page, obj, text);
  await refresh([page]);
}

export async function deleteReply(page: number, obj: number) {
  await engine.deleteReply(page, obj);
  await refresh([page]);
}

// ---------- XFDF ----------

export async function exportXFDF() {
  const { fileName } = get();
  const { toXFDF } = await import("./xfdf");
  const list = await engine.exportAnnots();
  if (!list.length) return toast("No comments to export");
  const xml = toXFDF(list, fileName);
  try {
    if (!(await exportFile(new Blob([xml], { type: "application/vnd.adobe.xfdf" }), fileName.replace(/\.pdf$/i, "") + ".xfdf"))) return;
  } catch {
    return toast("Couldn't save there. Try another folder.", "warn");
  }
  toast(`Exported ${list.length} comment${list.length > 1 ? "s" : ""}`, "ok");
}

export function importXFDF() {
  if (!guard()) return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".xfdf,application/vnd.adobe.xfdf,application/xml,text/xml";
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const { fromXFDF } = await import("./xfdf");
      const list = fromXFDF(await file.text());
      const { added, skipped, pages } = await engine.importAnnots(list, stampsByName(author()));
      await refresh(pages);
      toast(added ? `Imported ${added} comment${added > 1 ? "s" : ""}${skipped ? ` (${skipped} already here or unsupported)` : ""}` : "Nothing new to import", added ? "ok" : undefined);
    } catch (e) {
      toast(`Couldn't import “${file.name}”: ${e instanceof Error ? e.message : e}`, "warn");
    }
  };
  input.click();
}
