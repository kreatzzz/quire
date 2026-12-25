import { useSyncExternalStore } from "react";
import type { DocInfo, FoundContents, Point, Quad, RGB, SearchHit, SignatureReport } from "./engine/types";

export type Tool = "select" | "hand" | "highlight" | "note" | "draw" | "sign" | "redact"
  | "rect" | "ellipse" | "line" | "arrow" | "textbox" | "stamp"; // markup tools: src/markup/
export type Panel = "pages" | "outline" | "search" | "signatures" | "annotations" | "info" | "favorites" | "compare";
export type Fit = "width" | "page" | null;
export type ViewMenu = "layout" | "appearance";
export type Layout = "single" | "facing" | "book";
export type Paper = "original" | "paper" | "calm" | "night";
export type Accent = "blue" | "purple" | "pink" | "orange" | "green" | "graphite";

export interface State {
  status: "empty" | "loading" | "password" | "ready" | "error";
  error: string | null;
  fileName: string;
  info: DocInfo | null;
  // Bumped whenever page pixels change. `docRev` re-renders everything.
  docRev: number;
  pageRev: Record<number, number>;
  zoom: number; // 1 = actual size (96 dpi)
  fit: Fit;
  page: number;
  panel: Panel | null;
  tool: Tool;
  color: RGB; // markup
  ink: RGB; // pen
  theme: "system" | "light" | "dark";
  accent: Accent;
  paper: Paper;
  layout: Layout;
  continuous: boolean;
  presenting: boolean;
  viewMenu: ViewMenu | null; // the open toolbar menu
  // A page to scroll to once the viewer has measured itself (restoring a recent file).
  jump: number | null;
  query: string;
  hits: SearchHit[];
  hit: number;
  searching: boolean;
  // Both are read from the page text and dropped by `textChanged`. null: not looked yet.
  scans: boolean | null; // some pages are pictures of text, which Find can't see
  found: FoundContents | null;
  textRev: number;
  signatures: SignatureReport[] | null;
  verifying: boolean;
  history: { canUndo: boolean; canRedo: boolean; dirty: boolean };
  selected: { page: number; index: number } | null;
  textSel: { page: number; a: Point; b: Point; quads: Quad[] } | null;
  palette: boolean;
  signaturePad: boolean;
  revision: { length: number; label: string } | null;
  toast: { text: string; tone?: "ok" | "warn" } | null;
  // Exact scroll and back/forward history to put back when a tab is shown again.
  restore: ViewSnap | null;
  // Open documents, in strip order. Inactive tabs keep their fields in `snapshots`.
  tabs: Tab[];
  activeTab: number | null;
  // A sheet asking before an edited tab closes, or naming a new favorite.
  sheet: { kind: "close"; tab: number; quitting?: number[] } | { kind: "favorite" } | { kind: "updates" } | { kind: "default-app" } | null;
}

export interface ViewSnap {
  top: number;
  left: number;
  back: number[];
  fwd: number[];
}

export interface Tab {
  id: number;
  name: string;
  dirty: boolean; // as of when the tab was last left; the active tab reads live state
}

const PREFS = ["theme", "accent", "paper", "layout", "continuous", "color", "ink"] as const;
type Pref = (typeof PREFS)[number];

const prefs = (() => {
  try {
    return JSON.parse(localStorage.getItem("quire:prefs") ?? "{}") as Partial<Pick<State, Pref>>;
  } catch {
    return {};
  }
})();

let state: State = {
  status: "empty",
  error: null,
  fileName: "",
  info: null,
  docRev: 0,
  pageRev: {},
  zoom: 1,
  fit: "width",
  page: 0,
  panel: null,
  tool: "select",
  color: prefs.color ?? [1, 0.82, 0.2],
  ink: prefs.ink ?? [0.11, 0.2, 0.55],
  theme: prefs.theme ?? "system",
  accent: prefs.accent ?? "blue",
  paper: prefs.paper ?? "original",
  layout: prefs.layout ?? "single",
  continuous: prefs.continuous ?? true,
  presenting: false,
  viewMenu: null,
  jump: null,
  query: "",
  hits: [],
  hit: 0,
  searching: false,
  scans: null,
  found: null,
  textRev: 0,
  signatures: null,
  verifying: false,
  history: { canUndo: false, canRedo: false, dirty: false },
  selected: null,
  textSel: null,
  palette: false,
  signaturePad: false,
  revision: null,
  toast: null,
  restore: null,
  tabs: [],
  activeTab: null,
  sheet: null,
};

const listeners = new Set<() => void>();

export function get() {
  return state;
}

export function set(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const next = typeof patch === "function" ? patch(state) : patch;
  state = { ...state, ...next };
  if (PREFS.some((k) => k in next)) {
    localStorage.setItem("quire:prefs", JSON.stringify(Object.fromEntries(PREFS.map((k) => [k, state[k]]))));
  }
  for (const l of listeners) l();
}

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

export function bumpPages(pages: number[]) {
  set((s) => {
    const pageRev = { ...s.pageRev };
    for (const p of pages) pageRev[p] = (pageRev[p] ?? 0) + 1;
    return { pageRev };
  });
}

// Text came or went (recognition, redaction, undo, page edits): look at it afresh.
export const textChanged = () => set((s) => ({ scans: null, found: null, textRev: s.textRev + 1 }));

let toastTimer = 0;
export function toast(text: string, tone?: "ok" | "warn") {
  clearTimeout(toastTimer);
  set({ toast: { text, tone } });
  toastTimer = window.setTimeout(() => set({ toast: null }), 2600);
}

// ---------- tabs ----------

// Everything that belongs to one document. App-level prefs and transient UI stay global.
export const DOC_FIELDS = [
  "status", "error", "fileName", "info", "docRev", "pageRev", "zoom", "fit", "page", "panel", "jump",
  "query", "hits", "hit", "searching", "scans", "found", "textRev", "signatures", "verifying", "history", "selected", "textSel", "revision", "restore",
] as const satisfies readonly (keyof State)[];
export type DocState = Pick<State, (typeof DOC_FIELDS)[number]>;

export const docDefaults = (): DocState => ({
  status: "loading",
  error: null,
  fileName: "",
  info: null,
  docRev: 0,
  pageRev: {},
  zoom: 1,
  fit: "width",
  page: 0,
  panel: null,
  jump: null,
  query: "",
  hits: [],
  hit: 0,
  searching: false,
  scans: null,
  found: null,
  textRev: 0,
  signatures: null,
  verifying: false,
  history: { canUndo: false, canRedo: false, dirty: false },
  selected: null,
  textSel: null,
  revision: null,
  restore: null,
});

const snapshots = new Map<number, DocState>();

export function docState(s: State = state): DocState {
  return Object.fromEntries(DOC_FIELDS.map((k) => [k, s[k]])) as DocState;
}

// The current fields of any tab, active or not.
export function tabState(id: number): DocState | undefined {
  return id === state.activeTab ? docState() : snapshots.get(id);
}

// Like `set`, but for a tab that may be in the background by the time an await returns.
export function setFor(id: number, patch: Partial<DocState> | ((s: DocState) => Partial<DocState>)) {
  if (id === state.activeTab) return set(patch);
  const snap = snapshots.get(id);
  if (!snap) return;
  const next = { ...snap, ...(typeof patch === "function" ? patch(snap) : patch) };
  snapshots.set(id, next);
  set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, name: next.fileName, dirty: next.history.dirty } : t)) }));
}

// Swap the active tab's fields out and `id`'s in, in one update.
export function swapTab(id: number | null, extra: Partial<State> = {}) {
  set((s) => {
    const tabs = s.tabs.map((t) => (t.id === s.activeTab ? { ...t, name: s.fileName, dirty: s.history.dirty } : t));
    if (s.activeTab !== null && tabs.some((t) => t.id === s.activeTab)) snapshots.set(s.activeTab, { ...docState(s), restore: viewer.snap() });
    const next = id === null ? { ...docDefaults(), status: "empty" as const } : (snapshots.get(id) ?? docDefaults());
    if (id !== null) snapshots.delete(id);
    return { tabs, ...next, activeTab: id, ...extra };
  });
}

export function dropSnapshot(id: number) {
  snapshots.delete(id);
}

// The viewer registers itself here so panels can scroll it.
export const viewer = {
  scrollTo: (_page: number, _y?: number) => {},
  scrollBy: (_dy: number) => {},
  flip: (_dir: 1 | -1) => {},
  anchorCenter: () => {},
  back: () => {},
  forward: () => {},
  // The page and height (in points) being read.
  place: (): { page: number; y: number } | null => null,
  // Where the viewer is, so a tab can be put back exactly.
  snap: (): ViewSnap | null => null,
};
