// "Combine files…": order the picked PDFs, then make one document in a new tab.
import { X } from "lucide-react";
import { useState } from "react";
import { combineFiles } from "./actions";
import { baseName, formatBytes, pickPdfs } from "./files";
import { closeSheet } from "./Host";
import { primaryButton, quietButton, Sheet, sheetButton, sheetTitle } from "./Sheet";

const ROW = 40;
const fileKey = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;

export default function CombineSheet({ initial }: { initial: File[] }) {
  const [files, setFiles] = useState(initial);
  const [drag, setDrag] = useState<{ from: number; dy: number } | null>(null);
  const [busy, setBusy] = useState(false);

  // Where the dragged row would land, from how far it has moved.
  const target = drag ? Math.max(0, Math.min(files.length - 1, drag.from + Math.round(drag.dy / ROW))) : -1;

  const onPointerDown = (e: React.PointerEvent, from: number) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const y0 = e.clientY;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setDrag({ from, dy: ev.clientY - y0 });
    const up = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      const to = Math.max(0, Math.min(files.length - 1, from + Math.round((ev.clientY - y0) / ROW)));
      setDrag(null);
      if (to !== from)
        setFiles((f) => {
          const next = [...f];
          next.splice(to, 0, ...next.splice(from, 1));
          return next;
        });
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  // Rows between the dragged one and its target slide over to make room.
  const offset = (i: number) => {
    if (!drag) return 0;
    if (i === drag.from) return drag.dy;
    if (drag.from < target && i > drag.from && i <= target) return -ROW;
    if (drag.from > target && i < drag.from && i >= target) return ROW;
    return 0;
  };

  const combine = async () => {
    setBusy(true);
    if (await combineFiles(files)) closeSheet();
    setBusy(false);
  };

  return (
    <Sheet label="Combine files" width={400} onClose={closeSheet} onSubmit={() => void combine()}>
      <h2 className={sheetTitle}>Combine files</h2>
      <p className="mt-1 text-[13px] text-ink-2">Drag to set the order. The result opens in a new tab.</p>
      <ol className="scroll-quiet relative mt-4 max-h-[50vh] overflow-y-auto rounded-[14px] bg-surface-2">
        {files.map((f, i) => (
          <li
            key={fileKey(f)}
            onPointerDown={(e) => onPointerDown(e, i)}
            className={`flex cursor-grab items-center gap-3 pr-1.5 pl-3 select-none ${
              drag?.from === i ? "z-10 cursor-grabbing rounded-[10px] bg-surface shadow-float" : "transition-transform duration-300 ease-spring"
            } ${i ? "border-t border-line" : ""}`}
            style={{ height: ROW, transform: `translateY(${offset(i)}px)`, touchAction: "none" }}
          >
            <span className="tabular w-4 text-right text-[12px] text-ink-3">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{baseName(f.name)}</span>
            <span className="tabular text-[12px] text-ink-3">{formatBytes(f.size)}</span>
            <button
              type="button"
              aria-label={`Remove ${f.name}`}
              onClick={() => setFiles((x) => x.filter((_, k) => k !== i))}
              className="grid size-7 place-items-center rounded-full text-ink-3 hover:bg-surface-3 hover:text-ink"
            >
              <X size={14} strokeWidth={1.8} />
            </button>
          </li>
        ))}
        {!files.length && <li className="px-3 py-3 text-[13px] text-ink-3">No files</li>}
      </ol>
      <div className="mt-5 flex items-center gap-2">
        <button
          type="button"
          onClick={async () => {
            const more = await pickPdfs(true);
            // The same file twice would combine it twice; skip repeats.
            setFiles((f) => [...f, ...more.filter((m) => !f.some((x) => fileKey(x) === fileKey(m)))]);
          }}
          className={`${sheetButton} mr-auto pl-0 text-accent`}
        >
          Add files…
        </button>
        <button type="button" onClick={closeSheet} className={quietButton}>
          Cancel
        </button>
        <button autoFocus disabled={busy || files.length < 2} className={primaryButton}>
          {busy ? "Combining…" : "Combine"}
        </button>
      </div>
    </Sheet>
  );
}
