import { isNative, openAppSheet } from "../pwa";
import { openUpdates } from "../updates";
import { applyRedactions, closeDocument, cycleTab, present, print, redo, reopenClosedTab, save, toggleFullscreen, undo } from "../actions";
import { get, set, toast, viewer, type Layout, type Panel, type Paper } from "../store";
import { saveSignature } from "../viewer/signature";
import { openSigning } from "../signing/state";
import { chooseTool, setZoom, TOOLS, zoomStep } from "./Dock";
import { MOD } from "./IconButton";
import { markupCommands } from "../markup/commands";
import { organizeCommands } from "../organize/commands";

export interface Command {
  id: string;
  title: string;
  group: string;
  shortcut?: string;
  needsDoc?: boolean;
  run: () => void;
}

export const openPanel = (panel: Panel) => {
  set({ panel });
  if (panel === "search") window.dispatchEvent(new Event("quire:find"));
};

export function commands(openFile: () => void): Command[] {
  const s = get();
  return [
    { id: "open", title: "Open file…", group: "File", shortcut: `${MOD}O`, run: openFile },
    { id: "save", title: "Save a copy", group: "File", shortcut: `${MOD}S`, needsDoc: true, run: () => void save() },
    { id: "flatten", title: "Export flattened copy", group: "File", needsDoc: true, run: () => void save(true) },
    { id: "print", title: "Print…", group: "File", shortcut: `${MOD}P`, needsDoc: true, run: () => void print() },
    { id: "new-tab", title: "Open in new tab…", group: "File", shortcut: `${MOD}T`, run: openFile },
    { id: "close", title: s.tabs.length > 1 ? "Close tab" : "Close document", group: "File", shortcut: `${MOD}W`, needsDoc: true, run: closeDocument },
    { id: "reopen-tab", title: "Reopen closed tab", group: "File", shortcut: `${MOD}⇧T`, run: () => void reopenClosedTab(openFile) },
    ...(s.tabs.length > 1
      ? [
          { id: "next-tab", title: "Next tab", group: "File", shortcut: "Ctrl+Tab", run: () => cycleTab(1) },
          { id: "prev-tab", title: "Previous tab", group: "File", shortcut: "Ctrl+⇧Tab", run: () => cycleTab(-1) },
        ]
      : []),
    { id: "default-app", title: "Make Quire your PDF app…", group: "File", run: () => openAppSheet() },
    ...(isNative ? [{ id: "updates", title: "Check for updates…", group: "File", run: openUpdates }] : []),
    { id: "undo", title: "Undo", group: "Edit", shortcut: `${MOD}Z`, needsDoc: true, run: () => void undo() },
    { id: "redo", title: "Redo", group: "Edit", shortcut: `${MOD}⇧Z`, needsDoc: true, run: () => void redo() },
    { id: "redact", title: "Apply redactions", group: "Edit", needsDoc: true, run: () => void applyRedactions() },
    { id: "find", title: "Find in document", group: "Go", shortcut: `${MOD}F`, needsDoc: true, run: () => openPanel("search") },
    { id: "first", title: "First page", group: "Go", shortcut: "Home", needsDoc: true, run: () => viewer.scrollTo(0) },
    { id: "last", title: "Last page", group: "Go", shortcut: "End", needsDoc: true, run: () => viewer.scrollTo((s.info?.pageCount ?? 1) - 1) },
    { id: "goto", title: "Go to page…", group: "Go", shortcut: "G", needsDoc: true, run: () => (document.querySelector("[data-page-input]") as HTMLInputElement | null)?.focus() },
    { id: "fit-width", title: "Fit width", group: "View", shortcut: `${MOD}0`, needsDoc: true, run: () => set({ fit: "width" }) },
    { id: "fit-page", title: "Fit page", group: "View", shortcut: `${MOD}2`, needsDoc: true, run: () => set({ fit: "page" }) },
    { id: "actual", title: "Actual size", group: "View", shortcut: `${MOD}1`, needsDoc: true, run: () => setZoom(1) },
    { id: "zoom-in", title: "Zoom in", group: "View", shortcut: `${MOD}+`, needsDoc: true, run: () => zoomStep(1) },
    { id: "zoom-out", title: "Zoom out", group: "View", shortcut: `${MOD}−`, needsDoc: true, run: () => zoomStep(-1) },
    ...(
      [
        ["single", "Single page", `${MOD}6`],
        ["facing", "Two pages", `${MOD}7`],
        ["book", "Book view (cover alone)", `${MOD}8`],
      ] as [Layout, string, string][]
    ).map(([id, title, shortcut]) => ({ id: `layout-${id}`, title: `Layout: ${title}`, group: "View", shortcut, run: () => set({ layout: id }) })),
    { id: "continuous", title: s.continuous ? "Turn off continuous scroll" : "Turn on continuous scroll", group: "View", shortcut: "C", run: () => set((x) => ({ continuous: !x.continuous })) },
    ...(
      [
        ["original", "Original"],
        ["paper", "Paper"],
        ["calm", "Calm"],
        ["night", "Night"],
      ] as [Paper, string][]
    ).map(([id, title]) => ({ id: `paper-${id}`, title: `Page theme: ${title}`, group: "View", shortcut: id === "night" ? "I" : undefined, run: () => set({ paper: id }) })),
    {
      id: "theme",
      title: `Appearance: ${s.theme === "system" ? "Auto → Light" : s.theme === "light" ? "Light → Dark" : "Dark → Auto"}`,
      group: "View",
      run: () => set((x) => ({ theme: x.theme === "system" ? "light" : x.theme === "light" ? "dark" : "system" })),
    },
    { id: "present", title: "Start presentation", group: "View", shortcut: "F5", needsDoc: true, run: present },
    { id: "fullscreen", title: "Toggle full screen", group: "View", shortcut: "F11", run: toggleFullscreen },
    { id: "favorite", title: "Add page to Favorites…", group: "Go", shortcut: `${MOD}D`, needsDoc: true, run: () => set({ sheet: { kind: "favorite" } }) },
    { id: "back", title: "Go back", group: "Go", shortcut: "Alt+←", needsDoc: true, run: () => viewer.back() },
    { id: "forward", title: "Go forward", group: "Go", shortcut: "Alt+→", needsDoc: true, run: () => viewer.forward() },
    { id: "sidebar", title: "Toggle side panel", group: "View", shortcut: `${MOD}B`, needsDoc: true, run: () => set((x) => ({ panel: x.panel ? null : "pages" })) },
    ...(["pages", "outline", "annotations", "signatures", "favorites", "info"] as const).map((p) => ({
      id: `panel-${p}`,
      title: `Show ${{ pages: "pages", outline: "contents", annotations: "comments & marks", signatures: "signatures", favorites: "favorites", info: "document info" }[p]}`,
      group: "View",
      needsDoc: true,
      run: () => openPanel(p),
    })),
    ...TOOLS.map((t) => ({ id: `tool-${t.id}`, title: `${t.label} tool`, group: "Tools", shortcut: t.key, needsDoc: true, run: () => chooseTool(t.id) })),
    { id: "draw-sig", title: "Draw a new signature", group: "Tools", run: () => set({ signaturePad: true }) },
    { id: "digital-sign", title: "Sign with digital ID…", group: "Tools", needsDoc: true, run: () => openSigning("sign") },
    { id: "digital-ids", title: "Manage digital IDs…", group: "Tools", run: () => openSigning("ids") },
    { id: "trust", title: "Trust settings (trusted certificates, government trust lists)…", group: "Tools", run: () => openSigning("trust") },
    {
      id: "clear-sig",
      title: "Forget saved signature",
      group: "Tools",
      run: () => {
        saveSignature(null);
        toast("Saved signature removed");
      },
    },
    {
      id: "author",
      title: "Set comment author name…",
      group: "Tools",
      run: () => {
        const name = prompt("Name shown on your comments", localStorage.getItem("quire:author") ?? "");
        if (name !== null) localStorage.setItem("quire:author", name.trim());
      },
    },
    ...markupCommands(),
    ...organizeCommands(),
  ];
}
