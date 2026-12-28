import type { LucideIcon } from "lucide-react";

interface Props extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  label: string;
  shortcut?: string;
  active?: boolean;
  size?: "sm" | "md";
}

// Square icon button. The label doubles as tooltip and accessible name.
export function IconButton({ icon: Icon, label, shortcut, active, size = "md", className = "", ...rest }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={shortcut ? `${label}  ${shortcut}` : label}
      className={`relative grid shrink-0 place-items-center rounded-[9px] transition-[background-color,color,transform] active:scale-[0.94] disabled:pointer-events-none disabled:opacity-30 ${
        size === "sm" ? "size-8" : "size-9"
      } ${active ? "bg-accent/15 text-accent" : "text-ink/75 hover:bg-surface-2 hover:text-ink"} ${className}`}
      {...rest}
    >
      <Icon size={size === "sm" ? 16 : 18} strokeWidth={1.6} />
    </button>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-[5px] bg-surface-2 px-1.5 py-px font-sans text-[10.5px] font-medium text-ink-2">
      {children}
    </kbd>
  );
}

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? "⌘" : "Ctrl+";

// iOS-style segmented control: a raised thumb on a recessed track.
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: string; icon?: LucideIcon }[];
  onChange: (v: T) => void;
  label: string;
}) {
  const i = Math.max(0, options.findIndex((o) => o.id === value));
  return (
    <div role="radiogroup" aria-label={label} className="relative grid rounded-[9px] bg-surface-2 p-0.5" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      <span
        aria-hidden
        className="absolute inset-y-0.5 left-0.5 rounded-[7px] bg-surface shadow-[0_0_0_0.5px_rgb(0_0_0/0.06),0_2px_6px_rgb(0_0_0/0.1)] transition-transform duration-220 dark:bg-[#636366]"
        style={{ width: `calc((100% - 4px) / ${options.length})`, transform: `translateX(${i * 100}%)` }}
      />
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={o.id === value}
          onClick={() => onChange(o.id)}
          className={`relative z-10 flex h-7 items-center justify-center gap-1.5 rounded-[7px] text-[12px] font-medium transition-colors ${o.id === value ? "text-ink" : "text-ink-2 hover:text-ink"}`}
        >
          {o.icon && <o.icon size={14} strokeWidth={1.75} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors duration-220 ${checked ? "bg-ok dark:bg-ok" : "bg-surface-3"}`}
    >
      <span
        className={`absolute top-[2px] left-[2px] size-[18px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.25)] transition-transform duration-220 ${checked ? "translate-x-4" : ""}`}
      />
    </button>
  );
}
