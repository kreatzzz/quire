// Transient UI state for OCR, compare and read aloud. Compare results belong to
// the tab that asked, so they survive switching tabs and vanish with the tab.
import { useSyncExternalStore } from "react";
import type { Comparison } from "../compare/diff";
import type { Rect } from "../engine/types";

export interface CompareState {
  name: string; // the other file
  result: Comparison;
  current: number; // index into result.changes
}

interface UI {
  ocr: false | "page" | "all"; // the Recognize text sheet, and the pages it starts with
  // Someone tried to select text on a page that is a picture: offer to recognise it there.
  hint: { tab: number; page: number; y: number } | null;
  reading: boolean;
  compare: Record<number, CompareState>; // by tab id
  spoken: { page: number; boxes: Rect[] } | null; // what read aloud is saying
}

let ui: UI = { ocr: false, hint: null, reading: false, compare: {}, spoken: null };
const listeners = new Set<() => void>();

export const getUI = () => ui;

export function setUI(patch: Partial<UI> | ((u: UI) => Partial<UI>)) {
  ui = { ...ui, ...(typeof patch === "function" ? patch(ui) : patch) };
  for (const l of listeners) l();
}

export function useUI<T>(sel: (u: UI) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => sel(ui),
  );
}
