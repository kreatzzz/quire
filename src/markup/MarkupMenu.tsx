import { ChevronDown, Circle, Minus, MoveUpRight, Square, Stamp, Type } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { set, useStore, type Tool } from "../store";
import { IconButton } from "../ui/IconButton";
import { INK_COLORS, sameRGB } from "../ui/palette";
import { rgbCss } from "../viewer/geometry";
import { isMarkupTool, setMarkupPrefs, useMarkupPrefs, type MarkupTool } from "./prefs";
import { STAMPS } from "./stamps";

export const MARKUP_ICONS: Record<MarkupTool, typeof Square> = {
  rect: Square,
  ellipse: Circle,
  line: Minus,
  arrow: MoveUpRight,
  textbox: Type,
  stamp: Stamp,
};

const LABELS: Record<MarkupTool, string> = { rect: "Rectangle", ellipse: "Ellipse", line: "Line", arrow: "Arrow", textbox: "Text box", stamp: "Stamp" };
export const KEYS: Partial<Record<MarkupTool, string>> = { rect: "M", ellipse: "O", line: "L", arrow: "A", textbox: "B" };

function pick(tool: MarkupTool) {
  setMarkupPrefs({ last: tool });
  set({ tool: tool as Tool, textSel: null, selected: null });
}

// One Dock button for shapes, text boxes and stamps; the popover shows the choices (Preview's Shapes menu).
export function MarkupMenu({ disabled }: { disabled: boolean }) {
  const tool = useStore((s) => s.tool);
  const last = useMarkupPrefs((p) => p.last);
  const stamp = useMarkupPrefs((p) => p.stamp);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = isMarkupTool(tool);
  const shown = active ? tool : last;

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative flex items-center">
      <IconButton
        icon={MARKUP_ICONS[shown]}
        label={`${LABELS[shown]}${shown === "stamp" ? `: ${STAMPS.find((s) => s.id === stamp)?.title}` : ""}`}
        shortcut={KEYS[shown]}
        active={active}
        disabled={disabled}
        className="rounded-full"
        onClick={() => (active ? setOpen((o) => !o) : pick(last))}
      />
      <button
        aria-label="Shapes, text and stamps"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="-ml-1.5 grid h-9 w-3.5 place-items-center rounded-full text-ink-3 hover:text-ink disabled:opacity-30"
      >
        <ChevronDown size={11} strokeWidth={2} />
      </button>
      {open ? (
        <div role="menu" className="animate-rise absolute bottom-12 left-1/2 w-[212px] origin-bottom -translate-x-1/2 rounded-[14px] bg-material-solid p-[5px] shadow-float">
          <div className="flex justify-between px-0.5 pb-1">
            {(["rect", "ellipse", "line", "arrow", "textbox"] as const).map((t) => (
              <IconButton
                key={t}
                icon={MARKUP_ICONS[t]}
                label={LABELS[t]}
                shortcut={KEYS[t]}
                size="sm"
                active={tool === t}
                className="rounded-[9px]"
                onClick={() => {
                  pick(t);
                  setOpen(false);
                }}
              />
            ))}
          </div>
          <div className="mx-2 mb-1 h-px bg-line-strong" />
          {STAMPS.map((s) => (
            <button
              key={s.id}
              role="menuitemradio"
              aria-checked={tool === "stamp" && stamp === s.id}
              onClick={() => {
                setMarkupPrefs({ stamp: s.id });
                pick("stamp");
                setOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-[7px] px-2 py-[5px] text-left text-[13px] text-ink hover:bg-accent hover:text-accent-ink"
            >
              {s.title}
              {s.id === "reviewed" ? <span className="text-[11.5px] opacity-60">date and name</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

const WIDTHS = [1, 2, 4];
const SIZES = [10, 12, 14, 18, 24, 32];

// Dock options for the active markup tool: colour plus line width or text size.
export function MarkupOptions() {
  const tool = useStore((s) => s.tool);
  const stroke = useMarkupPrefs((p) => p.stroke);
  const text = useMarkupPrefs((p) => p.text);
  const width = useMarkupPrefs((p) => p.width);
  const size = useMarkupPrefs((p) => p.fontSize);
  if (!isMarkupTool(tool) || tool === "stamp") return null;
  const isText = tool === "textbox";
  const cur = isText ? text : stroke;
  return (
    <div className="animate-rise flex items-center gap-1.5 px-1.5">
      {INK_COLORS.map((c) => (
        <button
          key={c.name}
          title={c.name}
          aria-label={c.name}
          aria-pressed={sameRGB(cur, c.rgb)}
          onClick={() => setMarkupPrefs(isText ? { text: c.rgb } : { stroke: c.rgb })}
          className={`size-[18px] rounded-full shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.15)] ring-offset-2 ring-offset-material-solid transition-transform duration-150 hover:scale-110 ${sameRGB(cur, c.rgb) ? "ring-2 ring-accent" : ""}`}
          style={{ background: rgbCss(c.rgb) }}
        />
      ))}
      {isText ? (
        <select
          aria-label="Text size"
          value={size}
          onChange={(e) => setMarkupPrefs({ fontSize: Number(e.target.value) })}
          className="tabular ml-1 h-8 rounded-[8px] bg-transparent px-1 text-[13px] font-medium text-ink outline-none hover:bg-surface-2"
        >
          {SIZES.map((s) => (
            <option key={s} value={s}>
              {s} pt
            </option>
          ))}
        </select>
      ) : (
        <WidthPicker value={width} onChange={(w) => setMarkupPrefs({ width: w })} />
      )}
    </div>
  );
}

// Line widths drawn as lines: the glyph is the label.
export function WidthPicker({ value, onChange }: { value: number; onChange: (w: number) => void }) {
  return (
    <div role="radiogroup" aria-label="Line width" className="ml-1 flex items-center">
      {WIDTHS.map((w) => (
        <button
          key={w}
          role="radio"
          aria-checked={value === w}
          aria-label={`${w} pt`}
          title={`${w} pt`}
          onClick={() => onChange(w)}
          className={`grid h-7 w-7 place-items-center rounded-[8px] ${value === w ? "bg-accent/15" : "hover:bg-surface-2"}`}
        >
          <span className={`block w-3.5 rounded-full ${value === w ? "bg-accent" : "bg-ink/70"}`} style={{ height: w === 4 ? 3.5 : w === 2 ? 2 : 1 }} />
        </button>
      ))}
    </div>
  );
}
