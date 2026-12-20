import type { StampSpec } from "../engine/markup";
import type { RGB } from "../engine/types";

const GREEN: RGB = [0.14, 0.54, 0.24];
const RED: RGB = [0.8, 0.1, 0.12];
const BLUE: RGB = [0.1, 0.36, 0.78];
const AMBER: RGB = [0.75, 0.42, 0.05];

// Acrobat's standard stamp names, so other viewers know what they are.
export const STAMPS: { id: string; name: string; title: string; color: RGB }[] = [
  { id: "approved", name: "Approved", title: "Approved", color: GREEN },
  { id: "not-approved", name: "NotApproved", title: "Not Approved", color: RED },
  { id: "draft", name: "Draft", title: "Draft", color: BLUE },
  { id: "final", name: "Final", title: "Final", color: GREEN },
  { id: "confidential", name: "Confidential", title: "Confidential", color: RED },
  { id: "for-comment", name: "ForComment", title: "For Comment", color: AMBER },
  { id: "reviewed", name: "Reviewed", title: "Reviewed", color: BLUE },
];

const when = (d: Date) =>
  d.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

// The appearance to draw. "Reviewed" carries the date and who reviewed.
export function stampSpec(id: string, author: string, date = new Date()): StampSpec {
  const s = STAMPS.find((x) => x.id === id) ?? STAMPS[0];
  if (s.id !== "reviewed") return { name: s.name, title: s.title, color: s.color };
  return { name: s.name, title: s.title, color: s.color, sub: `${when(date)}${author ? ` by ${author}` : ""}` };
}

// For XFDF import: redraw known stamp names with Quire's appearance.
export const stampsByName = (author: string): Record<string, StampSpec> =>
  Object.fromEntries(STAMPS.map((s) => [s.name, s.id === "reviewed" ? { name: s.name, title: s.title, color: s.color } : stampSpec(s.id, author)]));
