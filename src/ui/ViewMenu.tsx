import { ALargeSmall, BookOpen, Check, createLucideIcon, Maximize, Play } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { present, toggleFullscreen } from "../actions";
import { set, useStore, type Accent, type Layout, type Paper, type State, type ViewMenu } from "../store";
import { IconButton, MOD, Segmented, Switch } from "./IconButton";

// Sheets of paper, drawn alike so the pair clearly means "two of these".
const OnePage = createLucideIcon("one-page", [["rect", { x: "6.5", y: "4", width: "11", height: "16", rx: "2", key: "a" }]]);
const TwoPages = createLucideIcon("two-pages", [
  ["rect", { x: "1.5", y: "5", width: "9", height: "14", rx: "1.75", key: "a" }],
  ["rect", { x: "13.5", y: "5", width: "9", height: "14", rx: "1.75", key: "b" }],
]);

const LAYOUTS: { id: Layout; label: string; key: string; icon: LucideIcon }[] = [
  { id: "single", label: "Single page", key: "6", icon: OnePage },
  { id: "facing", label: "Two pages", key: "7", icon: TwoPages },
  { id: "book", label: "Book", key: "8", icon: BookOpen },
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

// Which page arrangement, and the two ways to fill the screen with it.
function LayoutMenu() {
  const layout = useStore((s) => s.layout);
  const continuous = useStore((s) => s.continuous);
  return (
    <>
      <div role="radiogroup" aria-label="Page layout" className="p-1.5">
        {LAYOUTS.map((l) => (
          <button
            key={l.id}
            role="radio"
            aria-checked={layout === l.id}
            onClick={() => set({ layout: l.id })}
            className="flex h-9 w-full items-center gap-2.5 rounded-[14px] px-2.5 text-left text-[13px] text-ink transition-colors hover:bg-surface-2"
          >
            <l.icon size={16} strokeWidth={1.6} className={layout === l.id ? "text-accent" : "text-ink-2"} />
            <span className="flex-1">{l.label}</span>
            {layout === l.id ? <Check size={15} strokeWidth={2} className="text-accent" /> : <span className="text-[11.5px] text-ink-3">{`${MOD}${l.key}`}</span>}
          </button>
        ))}
      </div>
      <label className="flex items-center justify-between px-4 py-3 text-[13px] text-ink">
        Continuous scroll
        <Switch label="Continuous scroll" checked={continuous} onChange={(v) => set({ continuous: v })} />
      </label>
      <div className="grid grid-cols-2 gap-2 p-3">
        <button
          onClick={present}
          className="flex h-9 items-center justify-center gap-1.5 rounded-[10px] bg-accent text-[13px] font-medium text-accent-ink transition-transform active:scale-[0.97]"
        >
          <Play size={14} fill="currentColor" /> Present
        </button>
        <button
          onClick={() => {
            set({ viewMenu: null });
            toggleFullscreen();
          }}
          className="flex h-9 items-center justify-center gap-1.5 rounded-[10px] bg-surface-2 text-[13px] font-medium text-ink transition-transform hover:bg-surface-3 active:scale-[0.97]"
        >
          <Maximize size={14} /> Full screen
        </button>
      </div>
    </>
  );
}

function AppearanceMenu() {
  const paper = useStore((s) => s.paper);
  const theme = useStore((s) => s.theme);
  const accent = useStore((s) => s.accent);
  return (
    <>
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
    </>
  );
}

// A toolbar button and the glass menu under it. `place` lines the menu up with its button.
function MenuButton({ id, icon, label, place, children }: { id: ViewMenu; icon: LucideIcon; label: string; place: string; children: React.ReactNode }) {
  const open = useStore((s) => s.viewMenu === id);
  const button = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !menu.current?.contains(t)) set({ viewMenu: null });
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && set({ viewMenu: null });
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={button} className="relative">
      <IconButton icon={icon} label={label} size="sm" className="rounded-full" active={open} aria-expanded={open} onClick={() => set({ viewMenu: open ? null : id })} />
      {/* Portalled: a blurred surface can't nest inside another blurred surface. */}
      {open
        ? createPortal(
            <div
              ref={menu}
              role="dialog"
              aria-label={label}
              className={`glass animate-rise fixed top-[60px] z-50 origin-top-right divide-y divide-line overflow-hidden rounded-[20px] ${place}`}
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

export function ViewMenuButtons() {
  return (
    <>
      <MenuButton id="layout" icon={TwoPages} label="Page layout" place="right-[152px] w-[248px]">
        <LayoutMenu />
      </MenuButton>
      <MenuButton id="appearance" icon={ALargeSmall} label="Themes and appearance" place="right-[118px] w-[296px]">
        <AppearanceMenu />
      </MenuButton>
    </>
  );
}
