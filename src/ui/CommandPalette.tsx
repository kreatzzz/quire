import { CornerDownLeft, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { set, useStore, viewer } from "../store";
import { commands, type Command } from "./commands";

// Subsequence match, scored so contiguous and word-start hits rank first.
function score(title: string, q: string): number {
  if (!q) return 1;
  const t = title.toLowerCase();
  let ti = 0;
  let s = 0;
  let run = 0;
  for (const ch of q.toLowerCase()) {
    const i = t.indexOf(ch, ti);
    if (i < 0) return 0;
    run = i === ti ? run + 1 : 1;
    s += run * (i === 0 || t[i - 1] === " " ? 3 : 1);
    ti = i + 1;
  }
  return s;
}

export function CommandPalette({ onOpen }: { onOpen: () => void }) {
  const open = useStore((s) => s.palette);
  if (!open) return null;
  return <Palette onOpen={onOpen} />;
}

function Palette({ onOpen }: { onOpen: () => void }) {
  const hasDoc = useStore((s) => s.status === "ready");
  const pageCount = useStore((s) => s.info?.pageCount ?? 0);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const close = () => set({ palette: false });

  const list = useMemo((): Command[] => {
    const all = commands(onOpen).filter((c) => hasDoc || !c.needsDoc);
    // A bare number jumps to that page.
    const n = parseInt(q, 10);
    const jump =
      hasDoc && /^\d+$/.test(q.trim()) && n >= 1 && n <= pageCount
        ? [{ id: "jump", title: `Go to page ${n}`, group: "Go", run: () => viewer.scrollTo(n - 1) }]
        : [];
    return [
      ...jump,
      ...all
        .map((c) => ({ c, s: score(c.title, q) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .map((x) => x.c),
    ];
  }, [q, hasDoc, pageCount, onOpen]);

  const run = (i: number) => {
    const c = list[i];
    if (!c) return;
    close();
    c.run();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/10 pt-[16vh]" onPointerDown={close}>
      <div
        role="dialog"
        aria-label="Commands"
        className="glass animate-rise w-[600px] max-w-[calc(100vw-32px)] overflow-hidden rounded-[22px]"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <label className="flex h-14 items-center gap-3 border-b border-line px-5">
          <Search size={20} strokeWidth={1.75} className="text-ink-2" />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") close();
              if (e.key === "ArrowDown") (e.preventDefault(), setSel((s) => Math.min(list.length - 1, s + 1)));
              if (e.key === "ArrowUp") (e.preventDefault(), setSel((s) => Math.max(0, s - 1)));
              if (e.key === "Enter") run(sel);
            }}
            placeholder="Type a command, or a page number"
            className="flex-1 bg-transparent text-[20px] tracking-[-0.01em] outline-none placeholder:text-ink-3"
            style={{ userSelect: "text" }}
          />
        </label>
        <ul className="scroll-quiet max-h-[min(420px,60vh)] overflow-y-auto p-2" role="listbox">
          {list.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === sel}>
              <button
                onPointerMove={() => setSel(i)}
                onClick={() => run(i)}
                className={`group flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left ${i === sel ? "bg-accent text-accent-ink" : "text-ink"}`}
              >
                <span className="flex-1 truncate text-[14px]">{c.title}</span>
                <span className={`shrink-0 text-[12px] ${i === sel ? "text-accent-ink/75" : "text-ink-3"}`}>{c.shortcut ?? c.group}</span>
                {i === sel && <CornerDownLeft size={13} className="text-accent-ink/75" />}
              </button>
            </li>
          ))}
          {!list.length && <li className="px-3 py-6 text-center text-[12.5px] text-ink-3">No matching command</li>}
        </ul>
      </div>
    </div>
  );
}
