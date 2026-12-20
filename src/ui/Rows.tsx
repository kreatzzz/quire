// iOS Settings-style inset groups and rows, shared by the Signatures panel and
// the signing sheets.
import { Check as CheckMark, ChevronRight } from "lucide-react";

export type Tone = "ok" | "warn" | "bad" | "muted";
// Fine reads as quiet grey; only problems get colour.
export const TONE_TEXT: Record<Tone, string> = { ok: "text-ink-2", warn: "text-warn-text", bad: "text-bad", muted: "text-ink-2" };

export function Group({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`overflow-hidden rounded-[12px] bg-surface shadow-[0_0_0_0.5px_var(--line)] ${className}`}>{children}</div>;
}

// Rows separate with an inset hairline, like UIKit.
export const ROW = "relative px-3.5 py-2.5 [&+&]:before:absolute [&+&]:before:top-0 [&+&]:before:right-0 [&+&]:before:left-3.5 [&+&]:before:h-px [&+&]:before:bg-line";

export function Row({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`${ROW} flex items-center gap-3 ${className}`}>{children}</div>;
}

// Label on the left, finding on the right, explanation underneath.
export function Check({ label, value, tone, detail }: { label: string; value: string; tone: Tone; detail?: React.ReactNode }) {
  return (
    <div className={ROW}>
      <div className="flex items-baseline gap-3 text-[13.5px]">
        <span className="text-ink">{label}</span>
        <span className={`min-w-0 flex-1 truncate text-right ${TONE_TEXT[tone]}`}>{value}</span>
      </div>
      {detail && <p className="mt-0.5 text-[12px] leading-snug text-ink-2">{detail}</p>}
    </div>
  );
}

export function ActionRow({ children, onClick, expanded, tone = "accent" }: { children: React.ReactNode; onClick: () => void; expanded?: boolean; tone?: "accent" | "bad" }) {
  return (
    <button onClick={onClick} aria-expanded={expanded} className={`${ROW} flex w-full items-center gap-3 text-left transition-colors hover:bg-surface-2 active:bg-surface-3`}>
      <span className={`flex-1 text-[13.5px] ${tone === "bad" ? "text-bad" : "text-accent"}`}>{children}</span>
      {tone === "accent" && <ChevronRight size={15} strokeWidth={2} className={`text-ink-3 transition-transform duration-300 ease-spring ${expanded ? "rotate-90" : ""}`} />}
    </button>
  );
}

// A single-choice row with a trailing checkmark, like a UITableView selection.
export function ChoiceRow({ title, detail, selected, onSelect, disabled }: { title: string; detail?: string; selected: boolean; onSelect: () => void; disabled?: boolean }) {
  return (
    <button
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onSelect}
      className={`${ROW} flex w-full items-center gap-3 text-left transition-colors hover:bg-surface-2 active:bg-surface-3 disabled:opacity-40`}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] text-ink">{title}</span>
        {detail && <span className="block truncate text-[12px] text-ink-2">{detail}</span>}
      </span>
      {selected && <CheckMark size={16} strokeWidth={2.4} className="shrink-0 text-accent" />}
    </button>
  );
}

// A labelled text field inside a group.
export function FieldRow({ label, ...input }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={`${ROW} flex items-center gap-3 text-[13.5px]`}>
      <span className="shrink-0 text-ink">{label}</span>
      <input
        {...input}
        onKeyDown={(e) => e.stopPropagation()}
        className="min-w-0 flex-1 bg-transparent text-right text-ink outline-none placeholder:text-ink-3"
        style={{ userSelect: "text" }}
      />
    </label>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="px-4 pb-1.5 text-[12px] font-medium text-ink-2">{children}</h3>;
}

export function Footnote({ children }: { children: React.ReactNode }) {
  return <p className="px-4 pt-1.5 text-[12px] leading-snug text-ink-2">{children}</p>;
}
