// UI state for the digital-signing sheets. Tiny and separate from the main
// store: the sheets themselves load only when one of them opens.

import { useSyncExternalStore } from "react";
import type { Rect } from "../engine/types";

export type SigningSheet = "sign" | "ids" | "trust";

// Options chosen in the sign sheet, waiting for a box to be drawn on a page.
export interface PendingSign {
  idKey: string;
  reason?: string;
  location?: string;
  certify?: 1 | 2 | 3;
  ink: boolean;
  tsaUrl?: string;
}

interface SigningState {
  sheet: SigningSheet | null;
  placing: PendingSign | null;
  placed: { page: number; rect: Rect } | null;
}

let state: SigningState = { sheet: null, placing: null, placed: null };
const listeners = new Set<() => void>();

export const signingState = () => state;
export function setSigning(patch: Partial<SigningState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useSigning = <T,>(sel: (s: SigningState) => T): T => useSyncExternalStore(subscribe, () => sel(state));

export const openSigning = (sheet: SigningSheet) => setSigning({ sheet });
