// What the tool sheets do. Tools that change pages are one undo step each; the rest make a new file.
import { openFile, pickFile } from "../actions";
import { engine } from "../engine/client";
import { exportFile } from "../native";
import { allowed, run } from "../organize/actions";
import { baseName, cleanName, pickPdfs, pickPictures, saveAs, saveMany } from "../organize/files";
import { setOrg } from "../organize/state";
import { get, set, textChanged, toast } from "../store";
import type { NumberSpec, PaperSize, PictureFormat, WatermarkSpec } from "./engine";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Run a tool on the open document, or ask for one first.
export async function withDocument(fn: () => unknown) {
  if (get().status !== "ready") {
    await pickFile(async () => {
      for (const f of await pickPdfs(false)) await openFile(f);
    });
    if (get().status === "password") return toast("Unlock the document, then choose the tool again");
    if (get().status !== "ready") return;
  }
  await fn();
}

export const openTools = () => setOrg({ sheet: { kind: "tools" } });
export const openTool = (kind: "export" | "numbers" | "watermark" | "protect") => withDocument(() => setOrg({ sheet: { kind } }));

export async function openPictures(files?: File[]) {
  const picked = files ?? (await pickPictures());
  if (picked.length) setOrg({ sheet: { kind: "pictures", files: picked } });
}

// Draws on every page, as one undo step.
async function draw(fn: () => Promise<void>, done: string) {
  if (!(await allowed())) return;
  await run(async () => {
    await fn();
    set((s) => ({ docRev: s.docRev + 1 }));
    textChanged();
    toast(done, "ok");
  });
}
export const addPageNumbers = (spec: NumberSpec) => draw(() => engine.addPageNumbers(spec), "Added page numbers");
export const addWatermark = (spec: WatermarkSpec) => draw(() => engine.addWatermark(spec), "Added the watermark");

// Pictures MuPDF embeds as they are. Others (WebP, AVIF, HEIC where the system reads it) are converted.
const DIRECT = /^image\/(jpeg|png|gif|bmp|tiff)$/;
async function pictureBytes(f: File): Promise<ArrayBuffer> {
  if (DIRECT.test(f.type)) return f.arrayBuffer();
  const bitmap = await createImageBitmap(f).catch(() => {
    throw new Error(/\.hei[cf]$/i.test(f.name) ? `This system can't read “${f.name}”. Save it as a JPG first.` : `“${f.name}” isn't a picture Quire can read`);
  });
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  // Drawn at once, before the bitmap goes (see viewer/paint.ts).
  canvas.getContext("2d", { willReadFrequently: true })!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer();
}

export async function picturesToPdf(files: File[], size: PaperSize): Promise<boolean> {
  try {
    const list = await Promise.all(files.map(async (f) => ({ name: f.name, data: await pictureBytes(f) })));
    const data = await engine.picturesToPdf(list, size);
    const name = `${cleanName(files[0].name.replace(/\.\w+$/, ""))}.pdf`;
    await openFile(new File([data as Uint8Array<ArrayBuffer>], name, { type: "application/pdf" }), name, undefined, true);
    return true;
  } catch (e) {
    toast(message(e), "warn");
    return false;
  }
}

function mayCopy(): boolean {
  if (get().info?.permissions.copy !== false) return true;
  toast("This document doesn't allow copying", "warn");
  return false;
}

// One picture per page. `progress` hears how many are done; return false from it to stop.
export async function exportPictures(pages: number[], dpi: number, format: PictureFormat, progress: (done: number) => boolean): Promise<boolean> {
  if (!mayCopy()) return false;
  const { fileName, activeTab } = get();
  const base = cleanName(baseName(fileName));
  const digits = String(Math.max(...pages) + 1).length;
  const type = format === "png" ? "image/png" : "image/jpeg";
  const make = async (i: number) => {
    const data = await engine.pagePicture(i, dpi, format);
    return new Blob([data as Uint8Array<ArrayBuffer>], { type });
  };
  const name = (i: number) => `${base} (page ${String(i + 1).padStart(digits, "0")}).${format}`;
  try {
    if (pages.length === 1) {
      if (!(await exportFile(await make(pages[0]), name(pages[0])))) return false;
      toast("Saved the picture", "ok");
      return true;
    }
    let done = 0;
    const where = await saveMany(
      pages.map((i) => ({ name: name(i), data: () => make(i) })),
      () => progress(++done) && get().activeTab === activeTab,
    );
    if (where === null) return false;
    toast(done < pages.length ? `Stopped after ${done} of ${pages.length} pictures` : `Saved ${done} pictures to ${where}`, "ok");
    return true;
  } catch (e) {
    toast(`Couldn't save the pictures: ${message(e)}`, "warn");
    return false;
  }
}

export async function exportText() {
  if (!mayCopy()) return;
  try {
    const text = await engine.documentText();
    if (!text) return toast("There is no text to save. If this is a scan, recognize its text first.", "warn");
    if (await exportFile(new Blob([text], { type: "text/plain" }), `${cleanName(baseName(get().fileName))}.txt`)) toast("Saved the text", "ok");
  } catch (e) {
    toast(`Couldn't save the text: ${message(e)}`, "warn");
  }
}

// Resolves with a problem in words, null when saved, or undefined when cancelled.
export async function protect(password: string): Promise<string | null | undefined> {
  if (get().info?.permissions.edit === false) return "This document doesn't allow changes to its security.";
  try {
    if (!(await saveAs(await engine.protect(password), `${baseName(get().fileName)} (protected).pdf`))) return undefined;
    toast("Saved a copy that needs the password", "ok");
    return null;
  } catch (e) {
    return message(e);
  }
}

export async function removePassword() {
  const { info, fileName } = get();
  if (!info?.meta.Encryption || info.meta.Encryption === "None") return toast("This document has no password");
  // Opened with less than full rights: only the owner's password may lift the limits.
  if (Object.values(info.permissions).includes(false)) return toast("Open this document with its owner password first", "warn");
  try {
    if (await saveAs(await engine.unprotect(), `${baseName(fileName)} (no password).pdf`)) toast("Saved a copy without the password", "ok");
  } catch (e) {
    toast(`Couldn't save the copy: ${message(e)}`, "warn");
  }
}
