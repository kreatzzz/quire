import { BookOpen, Columns2, Maximize, Play, RectangleVertical, Type } from "lucide-react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { present, toggleFullscreen } from "../actions";
import { set, useStore, type Accent, type Layout, type Paper, type State } from "../store";
import { IconButton, Segmented, Switch } from "./IconButton";

const LAYOUTS: { id: Layout; label: string; icon: typeof BookOpen }[] = [
  { id: "single", label: "Single", icon: RectangleVertical },
  { id: "facing", label: "Two", icon: Columns2 },
  { id: "book", label: "Book", icon: BookOpen },
];

// Page themes, Books-style: the swatch is the paper, the "Aa" is the ink.
const PAPERS: { id: Paper; label: string; bg: string; fg: string }[] = [
  { id: "original", label: "Original", bg: "#ffffff", fg: "#1d1d1f" },
  { id: "paper", label: "Paper", bg: "#f6eedc", fg: "#3b2f1e" },
  { id: "calm", label: "Calm", bg: "#e9e4d6", fg: "#3a382f" },
  { id: "night", label: "Night", bg: "#1e1e1e", fg: "#e3e3e3" },
];

const ACCENTS: { id: Accent; color: string }[] = [
  { id: "blue", color: "#007aff" },
  { id: "purple", color: "#8e44d9" },
  { id: "pink", color: "#e5306f" },
  { id: "orange", color: "#e8730c" },
  { id: "green", color: "#28a745" },
  { id: "graphite", color: "#8e8e93" },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="px-4 py-3">
      <h3 className="mb-2 text-[11px] font-medium text-ink-3">{title}</h3>
      {children}
    </section>
  );
}

// Portalled: a blurred surface can't nest inside another blurred surface.
function ViewMenu({ ref }: { ref: React.Ref<HTMLDivElement> }) {
  const layout = useStore((s) => s.layout);
  const continuous = useStore((s) => s.continuous);
  const paper = useStore((s) => s.paper);
  const theme = useStore((s) => s.theme);
  const accent = useStore((s) => s.accent);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="View options"
      className="glass animate-rise fixed top-[60px] right-3 z-50 w-[296px] origin-top-right divide-y divide-line overflow-hidden rounded-[20px]"
    >
      <Section title="Layout">
        <Segmented label="Page layout" value={layout} options={LAYOUTS} onChange={(v) => set({ layout: v })} />
        <label className="mt-3 flex items-center justify-between text-[13px] text-ink">
          Continuous scroll
          <Switch label="Continuous scroll" checked={continuous} onChange={(v) => set({ continuous: v })} />
        </label>
      </Section>

      <Section title="Page">
        <div className="grid grid-cols-4 gap-2">
          {PAPERS.map((p) => (
            <button
              key={p.id}
              onClick={() => set({ paper: p.id })}
              aria-pressed={paper === p.id}
              className="group flex flex-col items-center gap-1.5"
            >
              <span
                className={`grid h-11 w-full place-items-center rounded-[11px] text-[15px] font-semibold transition-shadow duration-200 ${
                  paper === p.id ? "shadow-[0_0_0_2px_var(--accent)]" : "shadow-[0_0_0_0.5px_var(--line-strong)] group-hover:shadow-[0_0_0_1px_var(--line-strong)]"
                }`}
                style={{ background: p.bg, color: p.fg }}
              >
                Aa
              </span>
              <span className={`text-[11px] ${paper === p.id ? "font-medium text-ink" : "text-ink-2"}`}>{p.label}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Appearance">
        <Segmented<State["theme"]>
          label="Appearance"
          value={theme}
          options={[
            { id: "system", label: "Auto" },
            { id: "light", label: "Light" },
            { id: "dark", label: "Dark" },
          ]}
          onChange={(v) => set({ theme: v })}
        />
        <div className="mt-3 flex items-center justify-between">
          <span className="text-[13px] text-ink">Accent</span>
          <div className="flex gap-2">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                aria-label={`${a.id} accent`}
                aria-pressed={accent === a.id}
                onClick={() => set({ accent: a.id })}
                className={`size-[18px] rounded-full transition-transform duration-150 hover:scale-110 ${accent === a.id ? "ring-2 ring-offset-2 ring-offset-material-solid" : ""}`}
                style={{ background: a.color, ["--tw-ring-color" as string]: a.color }}
              />
            ))}
          </div>
        </div>
      </Section>

      <div className="grid grid-cols-2 gap-2 p-3">
        <button
          onClick={present}
          className="flex h-9 items-center justify-center gap-1.5 rounded-[10px] bg-accent text-[13px] font-medium text-accent-ink transition-transform active:scale-[0.97]"
        >
          <Play size={14} fill="currentColor" /> Present
        </button>
        <button
          onClick={() => {
            set({ viewMenu: false });
            toggleFullscreen();
          }}
          className="flex h-9 items-center justify-center gap-1.5 rounded-[10px] bg-surface-2 text-[13px] font-medium text-ink transition-transform hover:bg-surface-3 active:scale-[0.97]"
        >
          <Maximize size={14} /> Full screen
        </button>
      </div>
    </div>
  );
}

export function ViewMenuButton() {
  const open = useStore((s) => s.viewMenu);
  const ref = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menu.current?.contains(t)) set({ viewMenu: false });
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && set({ viewMenu: false });
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <IconButton icon={Type} label="View options" size="sm" className="rounded-full" active={open} aria-expanded={open} onClick={() => set({ viewMenu: !open })} />
      {open && createPortal(<ViewMenu ref={menu} />, document.body)}
    </div>
  );
}
