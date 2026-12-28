// UI state for the page organizer: thumbnail selection, its sheets and crop mode.
// Kept apart from the main store; everything here belongs to the active tab and
// is cleared when the tab changes.
import { useSyncExternalStore } from "react";
import { get as getMain, subscribe as subscribeMain } from "../store";

export type OrganizeSheet =
  | { kind: "combine"; files: File[] }
  | { kind: "split" }
  | { kind: "optimize" }
  | { kind: "tools" }
  | { kind: "pictures"; files: File[] }
  | { kind: "export" }
  | { kind: "numbers" }
  | { kind: "watermark" }
  | { kind: "protect" }
  | { kind: "confirm"; title: string; body: string; action: string; resolve: (ok: boolean) => void };

export interface OrganizeState {
  // Selected page indices, sorted. `anchor` is where Shift-click ranges start.
  selection: number[];
  anchor: number | null;
  sheet: OrganizeSheet | null;
  crop: { page: number } | null;
}

let state: OrganizeState = { selection: [], anchor: null, sheet: null, crop: null };
const listeners = new Set<() => void>();

export const getOrg = () => state;

export function setOrg(patch: Partial<OrganizeState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export function useOrg<T>(selector: (s: OrganizeState) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => selector(state),
  );
}

// A new tab starts with nothing selected; a pending confirmation is cancelled.
let tab = getMain().activeTab;
subscribeMain(() => {
  const next = getMain().activeTab;
  if (next === tab) return;
  tab = next;
  if (state.sheet?.kind === "confirm") state.sheet.resolve(false);
  setOrg({ selection: [], anchor: null, crop: null, sheet: state.sheet?.kind === "combine" || state.sheet?.kind === "pictures" ? state.sheet : null });
});

// The pages an action applies to: the selection while the Pages panel shows it, else the current page.
export function targetPages(): number[] {
  return state.selection.length && getMain().panel === "pages" ? state.selection : [getMain().page];
}
