import { Check, ChevronDown, ChevronLeft, ChevronRight, Hand, Highlighter, Minus, MousePointer2, PenTool, Plus, Signature, SquareX, StickyNote } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { get, set, useStore, viewer, type Tool } from "../store";
import { clampZoom } from "../viewer/Viewer";
import { rgbCss } from "../viewer/geometry";
import { IconButton, MOD } from "./IconButton";
import { INK_COLORS, MARKUP_COLORS, sameRGB } from "./palette";
import { loadSignature } from "../viewer/signature";
import { KEYS, MARKUP_ICONS, MarkupMenu, MarkupOptions } from "../markup/MarkupMenu";
import { isMarkupTool, setMarkupPrefs } from "../markup/prefs";
import { useInset } from "./Sidebar";

export const TOOLS: { id: Tool; label: string; icon: typeof Hand; key: string; markup?: boolean }[] = [
  { id: "select", label: "Select", icon: MousePointer2, key: "V" },
  { id: "hand", label: "Pan", icon: Hand, key: "H" },
  { id: "highlight", label: "Highlight", icon: Highlighter, key: "U" },
  { id: "note", label: "Note", icon: StickyNote, key: "T" },
  { id: "draw", label: "Draw", icon: PenTool, key: "D" },
  { id: "sign", label: "Sign", icon: Signature, key: "S" },
  { id: "redact", label: "Redact area", icon: SquareX, key: "R" },
  // Grouped behind the Dock's one markup button (src/markup/MarkupMenu.tsx).
  ...([
    ["rect", "Rectangle"],
    ["ellipse", "Ellipse"],
    ["line", "Line"],
    ["arrow", "Arrow"],
    ["textbox", "Text box"],
    ["stamp", "Stamp"],
  ] as const).map(([id, label]) => ({ id, label, icon: MARKUP_ICONS[id], key: KEYS[id] ?? "", markup: true })),
];

export function chooseTool(tool: Tool) {
  if (tool === "sign" && !loadSignature()) return set({ signaturePad: true });
  if (isMarkupTool(tool)) setMarkupPrefs({ last: tool });
  set({ tool, textSel: null, selected: null });
}

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 6, 8, 12, 16];

export function zoomStep(dir: 1 | -1) {
  const z = get().zoom;
  const next = dir > 0 ? (ZOOM_STEPS.find((s) => s > z + 0.001) ?? 16) : ([...ZOOM_STEPS].reverse().find((s) => s < z - 0.001) ?? 0.1);
  viewer.anchorCenter();
  set({ zoom: clampZoom(next), fit: null });
}

// Sumatra's Z: fit width → fit page → actual size.
export function cycleFit() {
  const { fit, zoom } = get();
  if (fit === "width") set({ fit: "page" });
  else if (fit === "page") setZoom(1);
  else set({ fit: "width", zoom });
}

export function setZoom(zoom: number) {
  viewer.anchorCenter();
  set({ zoom: clampZoom(zoom), fit: null });
}

function Divider() {
  return <span className="mx-1.5 h-5 w-px shrink-0 bg-line-strong" />;
}

function PageField() {
  const page = useStore((s) => s.page);
  const info = useStore((s) => s.info)!;
  const [draft, setDraft] = useState<string | null>(null);
  const label = info.pages[page]?.label ?? String(page + 1);
  const go = () => {
    if (draft === null) return;
    const byLabel = info.pages.findIndex((p) => p.label === draft);
    const n = byLabel >= 0 ? byLabel : parseInt(draft, 10) - 1;
    if (n >= 0 && n < info.pageCount) viewer.scrollTo(n);
    setDraft(null);
  };
  return (
    <div className="tabular flex items-center gap-1 px-0.5 text-[13px]">
      <input
        aria-label="Page number"
        value={draft ?? label}
        onFocus={(e) => {
          setDraft(label);
          requestAnimationFrame(() => e.target.select());
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={go}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
        className="h-8 w-11 rounded-[8px] bg-transparent text-center font-medium text-ink outline-none hover:bg-surface-2 focus:bg-surface-2 focus:ring-2 focus:ring-accent/40"
        style={{ userSelect: "text" }}
        data-page-input
      />
      <span className="whitespace-nowrap text-ink-3">/ {info.pageCount}</span>
    </div>
  );
}

function ZoomMenu() {
  const zoom = useStore((s) => s.zoom);
  const fit = useStore((s) => s.fit);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);
  const item = (label: string, kbd: string, run: () => void, on = false) => (
    <button
      key={label}
      onClick={() => {
        run();
        setOpen(false);
      }}
      className="group flex w-full items-center justify-between gap-6 rounded-[7px] px-2 py-[5px] text-left text-[13px] text-ink hover:bg-accent hover:text-accent-ink"
    >
      <span className="flex items-center gap-1.5">
        <Check size={13} strokeWidth={2.5} className={on ? "" : "invisible"} />
        {label}
      </span>
      <span className="text-[12px] text-ink-3 group-hover:text-accent-ink/80">{kbd}</span>
    </button>
  );
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="tabular flex h-8 min-w-[66px] items-center justify-center gap-0.5 rounded-[8px] px-1.5 text-[13px] font-medium text-ink hover:bg-surface-2"
      >
        {Math.round(zoom * 100)}%
        <ChevronDown size={12} className="text-ink-3" />
      </button>
      {open && (
        <div role="menu" className="animate-rise absolute right-0 bottom-12 w-56 origin-bottom-right rounded-[12px] bg-material-solid p-[5px] shadow-float">
          {item("Fit width", `${MOD}0`, () => set({ fit: "width" }), fit === "width")}
          {item("Fit page", `${MOD}2`, () => set({ fit: "page" }), fit === "page")}
          {item("Actual size", `${MOD}1`, () => setZoom(1), !fit && Math.abs(zoom - 1) < 0.001)}
          <div className="mx-2 my-1 h-px bg-line-strong" />
          {[0.5, 0.75, 1.25, 1.5, 2, 4].map((z) => item(`${z * 100}%`, "", () => setZoom(z), !fit && Math.abs(zoom - z) < 0.001))}
        </div>
      )}
    </div>
  );
}

function Swatches() {
  const tool = useStore((s) => s.tool);
  const color = useStore((s) => s.color);
  const ink = useStore((s) => s.ink);
  if (tool !== "highlight" && tool !== "draw") return null;
  const list = tool === "draw" ? INK_COLORS : MARKUP_COLORS;
  const cur = tool === "draw" ? ink : color;
  return (
    <div className="animate-fade flex items-center gap-1.5 px-1.5">
      {list.map((c) => (
        <button
          key={c.name}
          title={c.name}
          aria-label={c.name}
          aria-pressed={sameRGB(cur, c.rgb)}
          onClick={() => set(tool === "draw" ? { ink: c.rgb } : { color: c.rgb })}
          className={`size-[18px] rounded-full shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.15)] ring-offset-2 ring-offset-material-solid transition-transform hover:scale-110 ${sameRGB(cur, c.rgb) ? "ring-2 ring-accent" : ""}`}
          style={{ background: rgbCss(c.rgb) }}
        />
      ))}
    </div>
  );
}

export function Dock() {
  const tool = useStore((s) => s.tool);
  const page = useStore((s) => s.page);
  const count = useStore((s) => s.info?.pageCount ?? 0);
  const readOnly = useStore((s) => !!s.revision);
  const inset = useInset();

  return (
    // Centred on the pages, not the window; it glides with them when a panel opens.
    <div
      className="glass absolute bottom-4 left-1/2 z-30 flex h-12 items-center rounded-full px-1.5 whitespace-nowrap transition-[translate] duration-300"
      style={{ translate: `calc(-50% + ${inset / 2}px)` }}
    >
      <div role="toolbar" aria-label="Tools" className="flex items-center gap-0.5">
        {TOOLS.filter((t) => !t.markup).map((t) => (
          <Fragment key={t.id}>
            <IconButton
              icon={t.icon}
              label={t.label}
              shortcut={t.key}
              active={tool === t.id}
              className="rounded-full"
              disabled={readOnly && t.id !== "select" && t.id !== "hand"}
              onClick={() => chooseTool(t.id)}
            />
            {t.id === "draw" ? <MarkupMenu disabled={readOnly} /> : null}
          </Fragment>
        ))}
      </div>
      <Swatches />
      <MarkupOptions />
      <Divider />
      <IconButton icon={ChevronLeft} label="Previous page" className="rounded-full" shortcut="P" size="sm" disabled={page === 0} onClick={() => viewer.scrollTo(page - 1)} />
      <PageField />
      <IconButton icon={ChevronRight} label="Next page" className="rounded-full" shortcut="N" size="sm" disabled={page >= count - 1} onClick={() => viewer.scrollTo(page + 1)} />
      <Divider />
      <IconButton icon={Minus} label="Zoom out" className="rounded-full" shortcut={`${MOD}−`} size="sm" onClick={() => zoomStep(-1)} />
      <ZoomMenu />
      <IconButton icon={Plus} label="Zoom in" className="rounded-full" shortcut={`${MOD}+`} size="sm" onClick={() => zoomStep(1)} />
    </div>
  );
}
