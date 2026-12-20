import { useCallback, useEffect, useRef, useState } from "react";
import { closeDocument, currentRecent, deleteAnnot, openFile, pickFile, present, print, redo, save, stepHit, stopPresenting, toggleFullscreen, undo } from "./actions";
import { patchRecent } from "./recents";
import { get, set, subscribe, useStore, viewer } from "./store";
import { CommandPalette } from "./ui/CommandPalette";
import { openPanel } from "./ui/commands";
import { chooseTool, cycleFit, Dock, setZoom, TOOLS, zoomStep } from "./ui/Dock";
import { EmptyState } from "./ui/EmptyState";
import { PasswordPrompt, Toast } from "./ui/Overlays";
import { PANEL_WIDTH, Rail, Sidebar } from "./ui/Sidebar";
import { SignaturePad } from "./ui/SignaturePad";
import { TopBar } from "./ui/TopBar";
import { copySelection } from "./viewer/SelectionBar";
import { Viewer } from "./viewer/Viewer";

function useTheme() {
  const theme = useStore((s) => s.theme);
  const accent = useStore((s) => s.accent);
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && mq.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => {
    document.documentElement.dataset.accent = accent;
  }, [accent]);
}

const LINE = 56;
const screen = () => window.innerHeight * 0.85;

// Sumatra's keys: single letters for reading, modifiers for everything else.
function onKey(e: KeyboardEvent, openPicker: () => void) {
  const t = e.target as HTMLElement;
  if (t.closest("input, textarea, select, [contenteditable]")) return;
  const mod = e.metaKey || e.ctrlKey;
  const s = get();
  const ready = s.status === "ready";
  const k = e.key.toLowerCase();
  const run = (fn: () => void) => {
    e.preventDefault();
    fn();
  };

  // Presentation: everything advances or goes back; Escape leaves.
  if (s.presenting) {
    const next = ["arrowright", "arrowdown", "pagedown", " ", "n", "enter", "j"];
    const prev = ["arrowleft", "arrowup", "pageup", "backspace", "p", "k"];
    if (k === "escape" || k === "f5" || (mod && k === "l")) return run(stopPresenting);
    if (next.includes(k)) return run(() => viewer.flip(e.shiftKey && k === " " ? -1 : 1));
    if (prev.includes(k)) return run(() => viewer.flip(-1));
    if (k === "home") return run(() => viewer.scrollTo(0));
    if (k === "end") return run(() => viewer.scrollTo(s.info!.pageCount - 1));
    return;
  }

  if (ready && e.altKey && (k === "arrowleft" || k === "arrowright")) return run(k === "arrowleft" ? viewer.back : viewer.forward);

  if (mod) {
    const map: Record<string, () => void> = {
      o: openPicker,
      k: () => set({ palette: true }),
      ...(ready && {
        s: () => void save(),
        p: () => (e.shiftKey ? set({ palette: true }) : void print()),
        f: () => (e.shiftKey ? toggleFullscreen() : openPanel("search")),
        l: present,
        z: () => void (e.shiftKey ? redo() : undo()),
        y: () => void redo(),
        b: () => set((x) => ({ panel: x.panel ? null : "pages" })),
        w: closeDocument,
        c: () => void (s.textSel ? copySelection() : undefined),
        "0": () => set({ fit: "width" }),
        "1": () => setZoom(1),
        "2": () => set({ fit: "page" }),
        "6": () => set({ layout: "single" }),
        "7": () => set({ layout: "facing" }),
        "8": () => set({ layout: "book" }),
        "=": () => zoomStep(1),
        "+": () => zoomStep(1),
        "-": () => zoomStep(-1),
      }),
    };
    const fn = map[k];
    if (fn && !(k === "c" && !s.textSel)) run(fn);
    return;
  }
  if (k === "f11") return run(toggleFullscreen);
  if (!ready || e.altKey) return;

  if (k === "escape") {
    if (s.palette || s.signaturePad || s.viewMenu) return set({ palette: false, signaturePad: false, viewMenu: false });
    if (s.selected || s.textSel) return set({ selected: null, textSel: null });
    if (s.tool !== "select") return chooseTool("select");
    if (s.panel) return set({ panel: null });
    return;
  }
  if ((k === "delete" || k === "backspace") && s.selected) return void deleteAnnot(s.selected.page, s.selected.index);
  if (k === "f3" || (k === "enter" && s.hits.length && s.panel === "search")) return run(() => stepHit(e.shiftKey ? -1 : 1));
  const tool = TOOLS.find((x) => x.key.toLowerCase() === k);
  if (tool && !e.shiftKey) return chooseTool(tool.id);
  const last = (s.info?.pageCount ?? 1) - 1;
  const keys: Record<string, () => void> = {
    n: () => viewer.flip(1),
    p: () => viewer.flip(-1),
    arrowright: () => viewer.flip(1),
    arrowleft: () => viewer.flip(-1),
    j: () => viewer.scrollBy(LINE),
    k: () => viewer.scrollBy(-LINE),
    arrowdown: () => viewer.scrollBy(LINE),
    arrowup: () => viewer.scrollBy(-LINE),
    " ": () => viewer.scrollBy(e.shiftKey ? -screen() : screen()),
    pagedown: () => viewer.scrollBy(screen()),
    pageup: () => viewer.scrollBy(-screen()),
    home: () => viewer.scrollTo(0),
    end: () => viewer.scrollTo(last),
    c: () => set((x) => ({ continuous: !x.continuous })),
    z: cycleFit,
    i: () => set((x) => ({ paper: x.paper === "night" ? "original" : "night" })),
    g: () => (document.querySelector("[data-page-input]") as HTMLInputElement | null)?.focus(),
    f5: present,
    "/": () => openPanel("search"),
    "+": () => zoomStep(1),
    "=": () => zoomStep(1),
    "-": () => zoomStep(-1),
  };
  const fn = keys[k];
  if (fn) run(fn);
}

export function App() {
  useTheme();
  const status = useStore((s) => s.status);
  const info = useStore((s) => s.info);
  const error = useStore((s) => s.error);
  const panel = useStore((s) => s.panel);
  // A new document (not an edit) remounts the viewer so scroll state resets.
  const docKey = useStore((s) => s.fileName + (s.revision?.length ?? ""));
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const presenting = useStore((s) => s.presenting);
  const openPicker = useCallback(() => void pickFile(() => input.current?.click()), []);

  // Leaving full screen (Esc handled by the browser) also ends a presentation.
  useEffect(() => {
    const h = () => !document.fullscreenElement && stopPresenting();
    document.addEventListener("fullscreenchange", h);
    return () => document.removeEventListener("fullscreenchange", h);
  }, []);

  // Remember the reading position, Sumatra style.
  useEffect(() => {
    let timer = 0;
    let last = get().page;
    return subscribe(() => {
      const { page, revision } = get();
      if (page === last || !currentRecent || revision) return;
      last = page;
      clearTimeout(timer);
      const key = currentRecent;
      timer = window.setTimeout(() => void patchRecent(key, { page }), 600);
    });
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => onKey(e, openPicker);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [openPicker]);

  // Installed as an app, the OS can hand us files to open.
  useEffect(() => {
    const lq = (window as unknown as { launchQueue?: { setConsumer: (fn: (p: { files: FileSystemFileHandle[] }) => void) => void } }).launchQueue;
    lq?.setConsumer(async ({ files }) => {
      if (files[0]) void openFile(await files[0].getFile(), files[0].name, files[0]);
    });
  }, []);

  // Drag and drop anywhere.
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      depth++;
      setDragging(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const item = e.dataTransfer?.items[0] as (DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }) | undefined;
      const f = e.dataTransfer?.files[0];
      if (!f) return;
      // Keep a handle when the browser offers one, so recents can reopen the file.
      const handle = item?.getAsFileSystemHandle?.();
      if (handle) void handle.then((h) => openFile(f, f.name, h?.kind === "file" ? (h as FileSystemFileHandle) : undefined));
      else void openFile(f);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);

  // Warn before closing with unsaved edits.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (get().history.dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, []);

  const ready = status === "ready" && info;

  return (
    <main className="relative h-full overflow-hidden bg-canvas">
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void openFile(f);
          e.target.value = "";
        }}
      />

      {ready ? (
        <>
          <div className="absolute inset-y-0 right-0 transition-[left] duration-300 ease-spring" style={{ left: panel && !presenting ? PANEL_WIDTH + 68 : 0 }}>
            <Viewer key={docKey} info={info} />
            {/* Inside the viewer's box so it stays centred on the pages, not the window. */}
            {!presenting && <Dock />}
          </div>
          {!presenting && (
            <>
              <TopBar onOpen={openPicker} />
              <Rail />
              <Sidebar />
            </>
          )}
        </>
      ) : status === "password" ? (
        <PasswordPrompt />
      ) : status === "loading" ? (
        <div className="grid h-full place-items-center text-[12.5px] text-ink-3">Opening…</div>
      ) : (
        <EmptyState onOpen={openPicker} error={error} />
      )}

      {dragging && (
        <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-[28px] border-2 border-accent bg-accent/[0.06]">
          <p className="glass rounded-full px-5 py-2.5 text-[14px] font-medium text-ink">Drop to open</p>
        </div>
      )}

      <CommandPalette onOpen={openPicker} />
      <SignaturePad />
      <Toast />
    </main>
  );
}

