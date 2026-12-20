// File pickers and writers for the organizer. Prefer the File System Access API
// (Chromium) and fall back to an <input> and downloads elsewhere.

type OpenPicker = (o: object) => Promise<FileSystemFileHandle[]>;
type SavePicker = (o: object) => Promise<FileSystemFileHandle>;
type DirPicker = (o: object) => Promise<FileSystemDirectoryHandle>;
const w = window as unknown as { showOpenFilePicker?: OpenPicker; showSaveFilePicker?: SavePicker; showDirectoryPicker?: DirPicker };
const PDF_TYPE = { description: "PDF", accept: { "application/pdf": [".pdf"] } };
const aborted = (e: unknown) => (e as DOMException)?.name === "AbortError";

// Resolves with no files when the picker is cancelled.
export async function pickPdfs(multiple: boolean): Promise<File[]> {
  if (w.showOpenFilePicker) {
    try {
      const handles = await w.showOpenFilePicker({ multiple, types: [PDF_TYPE] });
      return await Promise.all(handles.map((h) => h.getFile()));
    } catch (e) {
      if (aborted(e)) return [];
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/pdf,.pdf";
    input.multiple = multiple;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

const pdfBlob = (data: Uint8Array) => new Blob([data as Uint8Array<ArrayBuffer>], { type: "application/pdf" });

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Resolves false when the picker was cancelled.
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
    }
  }
  download(blob, name);
  return true;
}

// Several files into a chosen folder, or downloaded one after another.
// Resolves with where they went, or null when cancelled.
export async function saveMany(files: { name: string; data: Uint8Array }[]): Promise<string | null> {
  if (w.showDirectoryPicker) {
    try {
      const dir = await w.showDirectoryPicker({ mode: "readwrite" });
      for (const f of files) {
        const out = await (await dir.getFileHandle(f.name, { create: true })).createWritable();
        await out.write(pdfBlob(f.data));
        await out.close();
      }
      return dir.name;
    } catch (e) {
      if (aborted(e)) return null;
    }
  }
  for (const f of files) {
    download(pdfBlob(f.data), f.name);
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
