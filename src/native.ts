// The desktop (Tauri) bridge. In a browser this file is all that loads: the Tauri
// packages are imported dynamically, only when running inside the desktop app.

export const isNative = "__TAURI_INTERNALS__" in window;
// WebKitGTK often draws without a GPU, where blurring the toolbars takes seconds a frame.
export const isLinuxApp = isNative && navigator.userAgent.includes("Linux");
if (isLinuxApp) document.documentElement.dataset.solid = "";

const tauri = () =>
  Promise.all([import("@tauri-apps/api/core"), import("@tauri-apps/api/event"), import("@tauri-apps/plugin-fs"), import("@tauri-apps/plugin-dialog")]).then(
    ([core, event, fs, dialog]) => ({ core, event, fs, dialog }),
  );

const baseName = (path: string) => path.split(/[\\/]/).pop() ?? "Untitled.pdf";

const mimeType = (path: string) => {
  const ext = path.split(".").pop()!.toLowerCase();
  if (ext === "pdf") return "application/pdf";
  return /^(jpe?g|png|webp|gif|bmp|tiff?|avif|hei[cf])$/.test(ext) ? `image/${{ jpg: "jpeg", tif: "tiff" }[ext] ?? ext}` : "";
};

export async function readFile(path: string): Promise<File> {
  const { fs } = await tauri();
  const bytes = await fs.readFile(path);
  return new File([bytes], baseName(path), { type: mimeType(path) });
}

export interface OpenedFile {
  file: File;
  ref: { path: string };
}
const readAll = (paths: string[]): Promise<OpenedFile[]> => Promise.all(paths.map(async (path) => ({ file: await readFile(path), ref: { path } })));

// Native open dialog. The files stay readable in later sessions (tauri-plugin-persisted-scope).
export async function pickFiles(name = "PDF", extensions = ["pdf"], multiple = true): Promise<OpenedFile[]> {
  const { dialog } = await tauri();
  // GTK tells capitals apart, and cameras write .JPG.
  if (isLinuxApp) extensions = extensions.flatMap((e) => [e, e.toUpperCase()]);
  return readAll([(await dialog.open({ multiple, filters: [{ name, extensions }] })) ?? []].flat());
}

// Gives the user a file: a save dialog in the desktop app, a download in a browser.
// Resolves false when cancelled, and rejects when it can't be written.
export async function exportFile(blob: Blob, name: string): Promise<boolean> {
  if (isNative) {
    const { fs, dialog } = await tauri();
    const ext = name.split(".").pop()!;
    const path = await dialog.save({ defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (!path) return false;
    await fs.writeFile(path, new Uint8Array(await blob.arrayBuffer()));
    return true;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return true;
}

// The desktop window's close button and Quit. While this listens, only `closeWindow` closes it.
export function onWindowClose(cb: () => void): () => void {
  const stop = import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
    getCurrentWindow().onCloseRequested((e) => {
      e.preventDefault();
      cb();
    }),
  );
  return () => void stop.then((f) => f());
}
export const closeWindow = () => import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().destroy());

// Full screen. WebKitGTK 2.50 (Ubuntu 22.04) crashes when the page asks for it, so in the Linux app the window does it.
const appWindow = () => import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow());
export const isFullscreen = async () => (isLinuxApp ? (await appWindow()).isFullscreen() : !!document.fullscreenElement);
export async function setFullscreen(on: boolean) {
  if (isLinuxApp) return (await appWindow()).setFullscreen(on);
  if (on) return document.documentElement.requestFullscreen?.().catch(() => {});
  if (document.fullscreenElement) return document.exitFullscreen();
}

// CORS-free fetch for revocation (OCSP/CRL) and timestamp requests. Plain fetch on the web.
export async function fetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  if (!isNative) return window.fetch(input, init);
  const http = await import("@tauri-apps/plugin-http");
  return http.fetch(input, init);
}

// Files the OS asks us to open: at launch, from a second launch, or macOS "Open With".
// The Rust side queues their paths and pings us; we drain the queue on each ping.
export function onOpenFiles(cb: (files: OpenedFile[]) => void): () => void {
  if (!isNative) return () => {};
  let stop: (() => void) | null = null;
  let cancelled = false;
  void tauri().then(async ({ core, event }) => {
    const drain = async () => {
      const paths = await core.invoke<string[]>("take_opened_files");
      if (paths.length) cb(await readAll(paths));
    };
    const unlisten = await event.listen("open-files", () => void drain());
    if (cancelled) return unlisten();
    stop = unlisten;
    await drain();
  });
  return () => {
    cancelled = true;
    stop?.();
  };
}

// Files dropped on the Linux window. WebKitGTK tells a page about the drop but not which files,
// so there the window receives them (src-tauri/tauri.linux.conf.json).
export function onDropFiles(over: (on: boolean) => void, drop: (files: OpenedFile[]) => void, failed: () => void): () => void {
  if (!isLinuxApp) return () => {};
  const stop = import("@tauri-apps/api/webview").then(({ getCurrentWebview }) =>
    getCurrentWebview().onDragDropEvent(({ payload: e }) => {
      if (e.type === "enter") over(e.paths.length > 0);
      else if (e.type === "leave") over(false);
      else if (e.type === "drop") {
        over(false);
        if (e.paths.length) readAll(e.paths).then(drop, failed);
      }
    }),
  );
  return () => void stop.then((f) => f());
}

if (isNative) {
  type SavePicker = (o: { suggestedName?: string }) => Promise<FileSystemFileHandle>;
  const w = window as unknown as { showSaveFilePicker?: SavePicker };
  // The webview has no File System Access API, so back the save picker with a native dialog.
  // Existing save code then works unchanged.
  w.showSaveFilePicker = async ({ suggestedName = "Untitled.pdf" }) => {
    const { fs, dialog } = await tauri();
    const path = await dialog.save({ defaultPath: suggestedName, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (!path) throw new DOMException("Save cancelled", "AbortError");
    const parts: BlobPart[] = [];
    const writable = {
      write: async (d: BlobPart) => void parts.push(d),
      close: async () => fs.writeFile(path, new Uint8Array(await new Blob(parts).arrayBuffer())),
    };
    return { kind: "file", name: baseName(path), createWritable: async () => writable } as unknown as FileSystemFileHandle;
  };

  // Same for a folder to put several files in. A name that is taken gets a number.
  (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker = async () => {
    const { fs, dialog } = await tauri();
    const { join } = await import("@tauri-apps/api/path");
    const dir = await dialog.open({ directory: true });
    if (!dir) throw new DOMException("Cancelled", "AbortError");
    const getFileHandle = async (name: string) => {
      let path = await join(dir, name);
      for (let n = 2; await fs.exists(path); n++) path = await join(dir, name.replace(/(\.\w+)?$/, ` ${n}$1`));
      const write = async (d: Blob) => fs.writeFile(path, new Uint8Array(await d.arrayBuffer()));
      return { createWritable: async () => ({ write, close: async () => {} }) };
    };
    return { name: baseName(dir), getFileHandle };
  };

  // Links in documents open in the default browser, not in a new webview.
  const open = window.open.bind(window);
  window.open = (url, ...rest) => {
    const href = url?.toString() ?? "";
    if (/^(https?|mailto):/i.test(href)) {
      void import("@tauri-apps/plugin-opener").then((o) => o.openUrl(href)).catch((e) => console.warn("Couldn't open the link", e));
      return null;
    }
    return open(url, ...rest);
  };
}
