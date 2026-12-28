// Page ranges as people type them.
export type Part = { name: string; pages: number[] };

export const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// "1-3, 4-9, 12" → page index lists, or a problem in words.
export function parseRanges(text: string, count: number): Part[] | string {
  const parts: Part[] = [];
  for (const raw of text.split(/[,;]/)) {
    const t = raw.trim();
    if (!t) continue;
    const m = /^(\d+)\s*(?:[-–—]\s*(\d+)?)?$/.exec(t);
    if (!m) return `“${t}” isn't a page or range`;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : t.match(/[-–—]/) ? count : a;
    if (a < 1 || b < a) return `“${t}” runs backwards`;
    if (b > count) return `“${t}” goes past the last page (${count})`;
    parts.push({ name: a === b ? `page ${a}` : `pages ${a}–${b}`, pages: span(a - 1, b - 1) });
  }
  return parts.length ? parts : "Type pages, such as 1-3, 4-9";
}
