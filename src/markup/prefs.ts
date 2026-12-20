// Markup tool settings and the comment author name, kept apart from the main
// store so the tools stay self-contained. Persisted per device.
import { useSyncExternalStore } from "react";
import type { RGB } from "../engine/types";

export const MARKUP_TOOLS = ["rect", "ellipse", "line", "arrow", "textbox", "stamp"] as const;
export type MarkupTool = (typeof MARKUP_TOOLS)[number];
export const isMarkupTool = (t: string): t is MarkupTool => (MARKUP_TOOLS as readonly string[]).includes(t);

export interface MarkupPrefs {
  stroke: RGB; // shapes
  width: number; // shape line width, pt
  text: RGB; // text boxes
  fontSize: number;
  stamp: string; // id from STAMPS
  last: MarkupTool; // what the Dock's markup button picks
  author: string;
}

const KEY = "quire:markup";
const AUTHOR = "quire:author"; // shared with the original "Set comment author" command

let prefs: MarkupPrefs = (() => {
  let saved: Partial<MarkupPrefs> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    /* defaults */
  }
  return {
    stroke: saved.stroke ?? [0.82, 0.18, 0.16],
    width: saved.width ?? 2,
    text: saved.text ?? [0.1, 0.1, 0.1],
    fontSize: saved.fontSize ?? 14,
    stamp: saved.stamp ?? "approved",
    last: saved.last ?? "rect",
    author: localStorage.getItem(AUTHOR) ?? "",
  };
})();

const listeners = new Set<() => void>();

export const markupPrefs = () => prefs;

export function setMarkupPrefs(patch: Partial<MarkupPrefs>) {
  prefs = { ...prefs, ...patch };
  try {
    const { author, ...rest } = prefs;
    localStorage.setItem(KEY, JSON.stringify(rest));
    localStorage.setItem(AUTHOR, author.trim());
  } catch {
    /* storage may be blocked */
  }
  for (const l of listeners) l();
}

export function useMarkupPrefs<T>(sel: (p: MarkupPrefs) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => sel(prefs),
  );
}

// The palette's older command writes localStorage directly; read it fresh.
export const author = () => (localStorage.getItem(AUTHOR) ?? prefs.author).trim();
