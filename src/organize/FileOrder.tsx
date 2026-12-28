// A numbered list of picked files: drag to reorder, or remove. Used by Combine and Pictures to PDF.
import { X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { MOVE, reduced } from "../ui/motion";
import { formatBytes } from "./files";
import { fadeIn } from "./sheetMotion";

const ROW = 40;
export const fileKey = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;
// The same file twice would go in twice; skip repeats.
export const addFiles = (list: File[], more: File[]) => [...list, ...more.filter((m) => !list.some((x) => fileKey(x) === fileKey(m)))];

export function FileOrder({ files, onChange }: { files: File[]; onChange: (update: (files: File[]) => File[]) => void }) {
  const [drag, setDrag] = useState<{ from: number; dy: number } | null>(null);
  // Where the dragged row would land, from how far it has moved.
  const target = drag ? drag.from + Math.round(drag.dy / ROW) : -1;

  // Rows glide home from wherever they are on screen when the order changes or a drag ends.
  const list = useRef<HTMLOListElement>(null);
  const seen = useRef<Set<string>>(null);
  const held = useRef<{ tops: Map<string, number>; lifted?: string } | null>(null);
  const rows = () => [...list.current!.querySelectorAll<HTMLElement>("[data-key]")].map((el) => [el.dataset.key!, el] as const);
  const hold = (lifted?: string) => {
    held.current = { tops: new Map(rows().map(([key, el]) => [key, el.getBoundingClientRect().top - list.current!.getBoundingClientRect().top])), lifted };
  };
  useLayoutEffect(() => {
    const from = held.current;
    held.current = null;
    let added = 0;
    for (const [key, el] of rows()) {
      if (seen.current && !seen.current.has(key)) fadeIn(el, Math.min(added++, 6) * 30);
      const top = from?.tops.get(key);
      if (top === undefined || reduced()) continue;
      const dy = top - el.offsetTop;
      const zIndex = key === from!.lifted ? 10 : 0; // the dropped row stays above the others
      if (Math.abs(dy) > 0.5) el.animate({ transform: [`translateY(${dy}px)`, "translateY(0)"], zIndex: [zIndex, zIndex] }, MOVE);
    }
    seen.current = new Set(files.map(fileKey));
  }, [files, drag === null]);

  const onPointerDown = (e: React.PointerEvent, from: number) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const y0 = e.clientY;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    // The row stays inside the list.
    const moved = (ev: PointerEvent) => Math.max(-from * ROW, Math.min((files.length - 1 - from) * ROW, ev.clientY - y0));
    const move = (ev: PointerEvent) => setDrag({ from, dy: moved(ev) });
    const up = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      const to = ev.type === "pointerup" ? from + Math.round(moved(ev) / ROW) : from;
      hold(fileKey(files[from]));
      setDrag(null);
      if (to !== from)
        onChange((f) => {
          const next = [...f];
          next.splice(to, 0, ...next.splice(from, 1));
          return next;
        });
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  // Rows between the dragged one and its target slide over to make room.
  const offset = (i: number) => {
    if (!drag) return 0;
    if (i === drag.from) return drag.dy;
    if (drag.from < target && i > drag.from && i <= target) return -ROW;
    if (drag.from > target && i < drag.from && i >= target) return ROW;
    return 0;
  };

  return (
    <div className="scroll-quiet mt-4 max-h-[50vh] overflow-y-auto rounded-[14px] bg-surface-2">
      {/* Clips moving rows, so they never make the box scroll. */}
      <ol ref={list} className="relative overflow-clip">
      {files.map((f, i) => (
        <li
          key={fileKey(f)}
          data-key={fileKey(f)}
          onPointerDown={(e) => onPointerDown(e, i)}
          className={`relative flex cursor-grab items-center gap-3 pr-1.5 pl-3 select-none ${
            drag?.from === i ? "z-10 cursor-grabbing rounded-[10px] bg-surface shadow-float transition-[background-color,box-shadow]" : drag ? "transition-transform duration-300" : "transition-[background-color,box-shadow]"
          } ${i ? "border-t border-line" : ""}`}
          style={{ height: ROW, transform: `translateY(${offset(i)}px)`, touchAction: "none" }}
        >
          <span className="tabular w-4 text-right text-[12px] text-ink-3">{i + 1}</span>
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{f.name.replace(/\.pdf$/i, "")}</span>
          <span className="tabular text-[12px] text-ink-3">{formatBytes(f.size)}</span>
          <button
            type="button"
            aria-label={`Remove ${f.name}`}
            onClick={() => {
              hold();
              onChange((x) => x.filter((_, k) => k !== i));
            }}
            className="grid size-7 place-items-center rounded-full text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink"
          >
            <X size={14} strokeWidth={1.8} />
          </button>
        </li>
      ))}
      {!files.length && <li className="px-3 py-3 text-[13px] text-ink-3">No files</li>}
      </ol>
    </div>
  );
}
