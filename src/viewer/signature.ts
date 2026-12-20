import { addInk } from "../actions";
import type { Point, Rect } from "../engine/types";

// A drawn signature, stored locally: strokes normalized to a 1-wide box.
export interface SavedSignature {
  strokes: Point[][];
  aspect: number; // height / width
}

const KEY = "quire:signature";

export function loadSignature(): SavedSignature | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}

export function saveSignature(sig: SavedSignature | null) {
  if (sig) localStorage.setItem(KEY, JSON.stringify(sig));
  else localStorage.removeItem(KEY);
}

export const SIGNATURE_WIDTH = 150; // pt

// Fit the signature inside `rect` (page space), keeping its proportions.
export function signatureStrokes(sig: SavedSignature, rect: Rect): Point[][] {
  const rw = rect[2] - rect[0];
  const rh = rect[3] - rect[1];
  const w = Math.min(rw, rh / sig.aspect);
  const h = w * sig.aspect;
  const ox = rect[0] + (rw - w) / 2;
  const oy = rect[1] + (rh - h) / 2;
  return sig.strokes.map((s) => s.map(([x, y]) => [ox + x * w, oy + (y / sig.aspect) * h] as Point));
}

export function placeSignature(page: number, sig: SavedSignature, rect: Rect) {
  return addInk(page, signatureStrokes(sig, rect), [0.08, 0.12, 0.32], 1.4, "Sign");
}
