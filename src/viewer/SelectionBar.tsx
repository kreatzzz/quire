import { Copy, Highlighter, Strikethrough, Underline, SquareX } from "lucide-react";
import { addMarkup } from "../actions";
import { engine } from "../engine/client";
import { get, set, toast, useStore } from "../store";
import { unionBox } from "./geometry";

export async function copySelection() {
  const sel = get().textSel;
  if (!sel) return;
  const text = await engine.copy(sel.page, sel.a, sel.b);
  await navigator.clipboard.writeText(text);
  toast("Copied");
}

const ACTIONS = [
  { label: "Copy", icon: Copy, run: copySelection },
  { label: "Highlight", icon: Highlighter, kind: "Highlight" },
  { label: "Underline", icon: Underline, kind: "Underline" },
  { label: "Strike out", icon: Strikethrough, kind: "StrikeOut" },
  { label: "Mark for redaction", icon: SquareX, kind: "Redact" },
] as const;

export function SelectionBar({ index, scale }: { index: number; scale: number }) {
  const sel = useStore((s) => s.textSel);
  const box = sel ? unionBox(sel.quads) : null;
  if (!sel || !box) return null;
  const run = async (a: (typeof ACTIONS)[number]) => {
    if ("run" in a) return a.run();
    set({ textSel: null });
    const color = a.kind === "Underline" ? ([0.15, 0.45, 0.95] as const) : a.kind === "StrikeOut" ? ([0.85, 0.2, 0.2] as const) : undefined;
    await addMarkup(index, a.kind, sel.quads, color ? [...color] : undefined);
  };
  const above = box[1] * scale > 52;
  return (
    <div
      className="glass animate-rise absolute z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-full p-1"
      style={{ left: ((box[0] + box[2]) / 2) * scale, top: above ? box[1] * scale - 44 : box[3] * scale + 8 }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {ACTIONS.map((a) => (
        <button
          key={a.label}
          title={a.label}
          aria-label={a.label}
          onClick={() => void run(a)}
          className="grid size-8 place-items-center rounded-md text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink active:scale-95"
        >
          <a.icon size={16} strokeWidth={1.75} />
        </button>
      ))}
    </div>
  );
}
