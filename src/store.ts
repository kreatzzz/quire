import { useSyncExternalStore } from "react";
import type { DocInfo, Point, Quad, RGB, SearchHit, SignatureReport } from "./engine/types";

export type Tool = "select" | "hand" | "highlight" | "note" | "draw" | "sign" | "redact";
export type Panel = "pages" | "outline" | "search" | "signatures" | "annotations" | "info";
export type Fit = "width" | "page" | null;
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
  viewMenu: boolean;
  // A page to scroll to once the viewer has measured itself (restoring a recent file).
  jump: number | null;
  query: string;
  hits: SearchHit[];
  hit: number;
  searching: boolean;
  signatures: SignatureReport[] | null;
  verifying: boolean;
  history: { canUndo: boolean; canRedo: boolean; dirty: boolean };
  selected: { page: number; index: number } | null;
  textSel: { page: number; a: Point; b: Point; quads: Quad[] } | null;
  palette: boolean;
  signaturePad: boolean;
  revision: { length: number; label: string } | null;
  toast: { text: string; tone?: "ok" | "warn" } | null;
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
  viewMenu: false,
  jump: null,
  query: "",
  hits: [],
  hit: 0,
  searching: false,
  signatures: null,
  verifying: false,
  history: { canUndo: false, canRedo: false, dirty: false },
  selected: null,
  textSel: null,
  palette: false,
  signaturePad: false,
  revision: null,
  toast: null,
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

let toastTimer = 0;
export function toast(text: string, tone?: "ok" | "warn") {
  clearTimeout(toastTimer);
  set({ toast: { text, tone } });
  toastTimer = window.setTimeout(() => set({ toast: null }), 2600);
}

// The viewer registers itself here so panels can scroll it.
export const viewer = {
  scrollTo: (_page: number, _y?: number) => {},
  scrollBy: (_dy: number) => {},
  flip: (_dir: 1 | -1) => {},
  anchorCenter: () => {},
  back: () => {},
  forward: () => {},
};
