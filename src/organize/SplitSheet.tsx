// "Split document…": every N pages, page ranges, or one file per top-level bookmark.
import { useMemo, useState } from "react";
import { get, useStore } from "../store";
import { Segmented } from "../ui/IconButton";
import { splitDocument } from "./actions";
import { baseName } from "./files";
import { closeSheet } from "./Host";
import { primaryButton, quietButton, Sheet, sheetTitle } from "./Sheet";

type Mode = "every" | "ranges" | "bookmarks";
type Part = { name: string; pages: number[] };

const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const field = "h-8 rounded-[9px] bg-surface-2 px-2.5 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:ring-2 focus:ring-accent/50";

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

export default function SplitSheet() {
  const info = useStore((s) => s.info)!;
  const count = info.pageCount;
  // Top-level bookmarks that point into the document, in page order.
  const marks = useMemo(() => {
    const seen = new Set<number>();
    return info.outline
      .filter((o) => o.page >= 0 && o.page < count && !seen.has(o.page) && seen.add(o.page))
      .sort((a, b) => a.page - b.page);
  }, [info, count]);
  const [mode, setMode] = useState<Mode>("every");
  const [every, setEvery] = useState(Math.min(10, Math.max(1, Math.ceil(count / 2))));
  const [ranges, setRanges] = useState("");
  const [busy, setBusy] = useState(false);

  const parts = useMemo((): Part[] | string => {
    if (mode === "ranges") return parseRanges(ranges, count);
    if (mode === "bookmarks") {
      if (marks.length < 2) return "This document has fewer than two top-level bookmarks";
      // Pages before the first bookmark stay with it.
      return marks.map((m, k) => ({ name: m.title, pages: span(k ? m.page : 0, (marks[k + 1]?.page ?? count) - 1) }));
    }
    const n = Math.max(1, Math.floor(every) || 1);
    return Array.from({ length: Math.ceil(count / n) }, (_, k) => {
      const a = k * n + 1;
      const b = Math.min(count, a + n - 1);
      return { name: a === b ? `page ${a}` : `pages ${a}–${b}`, pages: span(a - 1, b - 1) };
    });
  }, [mode, ranges, every, marks, count]);

  const problem = typeof parts === "string" ? parts : parts.length < 2 && mode === "every" ? "That makes one file, the same as the document" : null;
  const base = baseName(get().fileName);
  // Unique names: "Report (pages 1–3)".
  const named = typeof parts === "string" ? [] : parts.map((p, k) => ({ ...p, name: `${base} (${p.name})${parts.slice(0, k).some((q) => q.name === p.name) ? ` ${k + 1}` : ""}` }));

  const split = async () => {
    if (problem || !named.length) return;
    setBusy(true);
    if (await splitDocument(named)) closeSheet();
    setBusy(false);
  };

  const options: { id: Mode; label: string }[] = [
    { id: "every", label: "Every" },
    { id: "ranges", label: "Ranges" },
    ...(marks.length > 1 ? [{ id: "bookmarks" as const, label: "Bookmarks" }] : []),
  ];

  return (
    <Sheet label="Split document" width={380} onClose={closeSheet} onSubmit={() => void split()}>
      <h2 className={sheetTitle}>Split document</h2>
      <p className="mt-1 text-[13px] text-ink-2">Make separate files from parts of this document.</p>
      <div className="mt-4">
        <Segmented label="Split by" value={mode} options={options} onChange={setMode} />
      </div>
      <div className="mt-4 flex min-h-8 items-center gap-2 text-[13px] text-ink">
        {mode === "every" && (
          <>
            Every
            <input
              type="number"
              min={1}
              max={count}
              value={every}
              onChange={(e) => setEvery(Number(e.target.value))}
              aria-label="Pages per file"
              className={`${field} tabular w-16 text-right`}
              style={{ userSelect: "text" }}
            />
            {every === 1 ? "page" : "pages"}
          </>
        )}
        {mode === "ranges" && (
          <input
            autoFocus
            value={ranges}
            onChange={(e) => setRanges(e.target.value)}
            placeholder="1-3, 4-9"
            aria-label="Page ranges"
            className={`${field} w-full`}
            style={{ userSelect: "text" }}
          />
        )}
        {mode === "bookmarks" && <span className="text-ink-2">One file per chapter in Contents.</span>}
      </div>
      <p className={`mt-3 min-h-[18px] text-[12px] ${problem ? "text-warn-text" : "text-ink-3"}`}>
        {problem ?? `Makes ${named.length} files: ${named.slice(0, 2).map((p) => `“${p.name}”`).join(", ")}${named.length > 2 ? "…" : ""}`}
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={closeSheet} className={quietButton}>
          Cancel
        </button>
        <button disabled={busy || !!problem} className={primaryButton}>
          {busy ? "Saving…" : "Split…"}
        </button>
      </div>
    </Sheet>
  );
}
