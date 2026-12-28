import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { closeDocument, currentRecent, cycleTab, deleteAnnot, openFile, pickFile, present, print, quit, redo, reopenClosedTab, save, stepHit, stopPresenting, toggleFullscreen, undo } from "./actions";
import { patchRecent } from "./recents";
import { isNative, onDropFiles, onOpenFiles, onWindowClose } from "./native";
import { get, set, subscribe, tabState, toast, useStore, viewer } from "./store";
import { AppSheetHost } from "./ui/AppSheetHost";
import { SigningHost } from "./signing/SigningHost";
import { CommandPalette } from "./ui/CommandPalette";
import { openPanel } from "./ui/commands";
import { chooseTool, cycleFit, Dock, setZoom, TOOLS, zoomStep } from "./ui/Dock";
import { EmptyState } from "./ui/EmptyState";
import { PasswordPrompt, Toast } from "./ui/Overlays";
import { Rail, Sidebar } from "./ui/Sidebar";
import { TabSheets } from "./ui/TabSheets";
import { MarkupHost } from "./markup/Host";
import { OrganizeHost } from "./organize/Host";
import { rotatePages } from "./organize/actions";
import { openPictures, openTools } from "./tools/actions";
import { TopBar } from "./ui/TopBar";
import { copySelection } from "./viewer/SelectionBar";
import { Viewer } from "./viewer/Viewer";

const SignaturePad = lazy(() => import("./ui/SignaturePad"));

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
  const mod = e.metaKey || e.ctrlKey;
  // In a text field, only ⌘/Ctrl shortcuts that don't edit text.
  if (t.closest("input, textarea, select, [contenteditable]") && (!mod || e.altKey || /^[acvxyz]$/i.test(e.key))) return;
  const s = get();
  const ready = s.status === "ready";
  // WebKitGTK calls Shift+Tab "Unidentified"; its code is right.
  const k = e.code === "Tab" ? "tab" : e.key.toLowerCase();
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

  // Tabs: Ctrl+Tab / Ctrl+Shift+Tab and Ctrl+PageDown / PageUp, as in browsers.
  if (e.ctrlKey && (k === "tab" || k === "pagedown" || k === "pageup")) return run(() => cycleTab(k === "pageup" || (k === "tab" && e.shiftKey) ? -1 : 1));

  // Rotate: ⌘/Ctrl [ and ], or Sumatra's Ctrl+Shift+Minus / Plus (by key position, since Shift changes the character).
  if (ready && mod && (k === "[" || k === "]" || (e.shiftKey && (e.code === "Minus" || e.code === "Equal"))))
    return run(() => void rotatePages(k === "]" || e.code === "Equal" ? 90 : -90));

  if (mod) {
    const map: Record<string, () => void> = {
      o: openPicker,
      t: () => (e.shiftKey ? void reopenClosedTab(openPicker) : openPicker()),
      k: () => set({ palette: true }),
      e: openTools,
      ...(s.tabs.length > 0 && { w: closeDocument }),
      ...(ready && {
        s: () => void save(),
        p: () => (e.shiftKey ? set({ palette: true }) : void print()),
        f: () => (e.shiftKey ? toggleFullscreen() : openPanel("search")),
        l: present,
        z: () => void (e.shiftKey ? redo() : undo()),
        y: () => void redo(),
        b: () => set((x) => ({ panel: x.panel ? null : "pages" })),
        d: () => set({ sheet: { kind: "favorite" } }),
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
    if (s.palette || s.signaturePad || s.viewMenu) return set({ palette: false, signaturePad: false, viewMenu: null });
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

const allPictures = (files: File[]) => files.length > 0 && files.every((f) => f.type.startsWith("image/"));

export function App() {
  useTheme();
  const status = useStore((s) => s.status);
  const info = useStore((s) => s.info);
  const error = useStore((s) => s.error);
  // A new document (not an edit) remounts the viewer so scroll state resets.
  const docKey = useStore((s) => `${s.activeTab}:${s.revision?.length ?? ""}`);
  const tabbed = useStore((s) => s.tabs.length > 1);
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const presenting = useStore((s) => s.presenting);
  const signaturePad = useStore((s) => s.signaturePad);
  const openPicker = useCallback(() => void pickFile(() => input.current?.click()), []);

  // Leaving full screen (Esc handled by the browser) also ends a presentation.
  useEffect(() => {
    const h = () => !document.fullscreenElement && stopPresenting();
    document.addEventListener("fullscreenchange", h);
    return () => document.removeEventListener("fullscreenchange", h);
  }, []);

  // Remember the reading position, Sumatra style: per file, so switching tabs
  // never cancels the write for the tab being left.
  useEffect(() => {
    const timers = new Map<string, number>();
    let last = "";
    return subscribe(() => {
      const { page, revision } = get();
      const key = currentRecent;
      if (!key || revision || `${key}#${page}` === last) return;
      last = `${key}#${page}`;
      clearTimeout(timers.get(key));
      timers.set(key, window.setTimeout(() => void patchRecent(key, { page }), 600));
    });
  }, []);

  // Panels without the picker in reach (favorites) ask for it with an event.
  useEffect(() => {
    window.addEventListener("quire:open", openPicker);
    return () => window.removeEventListener("quire:open", openPicker);
  }, [openPicker]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => onKey(e, openPicker);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [openPicker]);

  // Installed as an app, the OS can hand us files to open.
  useEffect(() => {
    const lq = (window as unknown as { launchQueue?: { setConsumer: (fn: (p: { files: FileSystemFileHandle[] }) => void) => void } }).launchQueue;
    lq?.setConsumer(async ({ files }) => {
      for (const h of files) await openFile(await h.getFile(), h.name, h);
    });
    // Desktop app: the same, for files the OS hands to the native shell.
    return onOpenFiles(async (files) => {
      for (const { file, ref } of files) await openFile(file, file.name, ref);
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
      type Item = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> };
      const dt = e.dataTransfer;
      if (!dt) return;
      const dropped = [...dt.files];
      if (allPictures(dropped)) return void openPictures(dropped);
      // Keep a handle when the browser offers one, so recents can reopen the file.
      // Handles must be asked for during the event; each file opens in its own tab.
      const drops = [...dt.files].map((f, i) => ({ f, handle: isNative ? undefined : (dt.items[i] as Item | undefined)?.getAsFileSystemHandle?.() }));
      void (async () => {
        for (const { f, handle } of drops) {
          const h = await handle?.catch(() => null);
          await openFile(f, f.name, h?.kind === "file" ? (h as FileSystemFileHandle) : undefined);
        }
      })();
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    const stop = onDropFiles(
      setDragging,
      async (files) => {
        const list = files.map((f) => f.file);
        if (allPictures(list)) return openPictures(list);
        for (const { file, ref } of files) await openFile(file, file.name, ref);
      },
      () => toast("Couldn't read what you dropped", "warn"),
    );
    return () => {
      stop();
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);

  // Warn before closing with unsaved edits.
  useEffect(() => {
    if (isNative) return onWindowClose(() => quit());
    const h = (e: BeforeUnloadEvent) => {
      if (get().tabs.some((t) => tabState(t.id)?.history.dirty)) e.preventDefault();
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
        multiple
        onChange={(e) => {
          const list = [...(e.target.files ?? [])];
          e.target.value = "";
          void (async () => {
            for (const f of list) await openFile(f);
          })();
        }}
      />

      {ready ? (
        <>
          <Viewer key={docKey} info={info} />
          {!presenting && <Dock key={`dock:${docKey}`} />}
          {!presenting && (
            <>
              <TopBar onOpen={openPicker} />
              <Rail />
              <Sidebar />
            </>
          )}
        </>
      ) : status === "password" ? (
        <>
          <PasswordPrompt />
          {tabbed && <TopBar onOpen={openPicker} />}
        </>
      ) : status === "loading" ? (
        <>
          <div className="grid h-full place-items-center text-[12.5px] text-ink-3">Opening…</div>
          {tabbed && <TopBar onOpen={openPicker} />}
        </>
      ) : (
        <EmptyState onOpen={openPicker} error={error} />
      )}

      {dragging && (
        <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-[28px] border-2 border-accent bg-accent/[0.06]">
          <p className="glass rounded-full px-5 py-2.5 text-[14px] font-medium text-ink">Drop to open</p>
        </div>
      )}

      <CommandPalette onOpen={openPicker} />
      {signaturePad && (
        <Suspense fallback={null}>
          <SignaturePad />
        </Suspense>
      )}
      <TabSheets />
      <MarkupHost />
      <OrganizeHost />
      <AppSheetHost />
      <SigningHost />
      <Toast />
    </main>
  );
}

