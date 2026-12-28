// File pickers and writers for the organizer. Prefer the File System Access API
// (Chromium) and fall back to an <input> and downloads elsewhere.

import { exportFile, isNative, pickFiles } from "../native";

type OpenPicker = (o: object) => Promise<FileSystemFileHandle[]>;
type SavePicker = (o: object) => Promise<FileSystemFileHandle>;
type DirPicker = (o: object) => Promise<FileSystemDirectoryHandle>;
const w = window as unknown as { showOpenFilePicker?: OpenPicker; showSaveFilePicker?: SavePicker; showDirectoryPicker?: DirPicker };
type FileType = { description: string; accept: Record<string, string[]> };
const PDF_TYPE: FileType = { description: "PDF", accept: { "application/pdf": [".pdf"] } };
const PICTURE_TYPE: FileType = { description: "Pictures", accept: { "image/*": [".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".tif", ".tiff", ".avif", ".heic"] } };
const aborted = (e: unknown) => (e as DOMException)?.name === "AbortError";

// Resolves with no files when the picker is cancelled.
export const pickPdfs = (multiple: boolean) => pick(multiple, PDF_TYPE);
export const pickPictures = () => pick(true, PICTURE_TYPE);

async function pick(multiple: boolean, type: FileType): Promise<File[]> {
  // Not an <input> in the desktop app: on a Mac, choosing a HEIC photo there does nothing.
  if (isNative) {
    const extensions = Object.values(type.accept).flat().map((e) => e.slice(1));
    return (await pickFiles(type.description, extensions, multiple)).map((f) => f.file);
  }
  if (w.showOpenFilePicker) {
    try {
      const handles = await w.showOpenFilePicker({ multiple, types: [type] });
      return await Promise.all(handles.map((h) => h.getFile()));
    } catch (e) {
      if (aborted(e)) return [];
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = Object.entries(type.accept).flat(2).join(",");
    input.multiple = multiple;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

export const pdfBlob = (data: Uint8Array) => new Blob([data as Uint8Array<ArrayBuffer>], { type: "application/pdf" });

// Resolves false when the picker was cancelled, and rejects when the desktop app can't write there.
export async function saveAs(data: Uint8Array, name: string): Promise<boolean> {
  const blob = pdfBlob(data);
  if (w.showSaveFilePicker) {
    try {
      const handle = await w.showSaveFilePicker({ suggestedName: name, types: [PDF_TYPE] });
      const out = await handle.createWritable();
      await out.write(blob);
      await out.close();
      return true;
    } catch (e) {
      if (aborted(e)) return false;
      if (isNative) throw e;
    }
  }
  return exportFile(blob, name);
}

// Several files into a chosen folder, or downloaded one after another.
// Each is made only when its turn comes, so many large files don't fill the memory.
// Resolves with where they went, or null when cancelled. `next` runs after each; false stops.
export async function saveMany(files: { name: string; data: () => Promise<Blob> }[], next: () => boolean = () => true): Promise<string | null> {
  if (w.showDirectoryPicker) {
    try {
      const dir = await w.showDirectoryPicker({ mode: "readwrite" });
      for (const f of files) {
        const out = await (await dir.getFileHandle(f.name, { create: true })).createWritable();
        await out.write(await f.data());
        await out.close();
        if (!next()) break;
      }
      return dir.name;
    } catch (e) {
      if (aborted(e)) return null;
      if (isNative) throw e;
    }
  }
  for (const f of files) {
    await exportFile(await f.data(), f.name);
    if (!next()) break;
    // Browsers drop downloads fired in the same instant.
    await new Promise((r) => setTimeout(r, 250));
  }
  return "Downloads";
}

// Safe for file names on every platform.
export const cleanName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Untitled";
export const baseName = (name: string) => name.replace(/\.pdf$/i, "");

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}
