import { useEffect } from "react";
import { useSheetMotion } from "./sheetMotion";

// Tab goes round inside the sheet, never to the page behind it.
function cycleFocus(form: HTMLElement, back: boolean) {
  const stops = [...form.querySelectorAll<HTMLElement>("input, button, [tabindex='0']")].filter((el) => el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[inert]"));
  const at = stops.indexOf(document.activeElement as HTMLElement);
  (back ? stops.at(at < 0 ? -1 : at - 1) : stops[(at + 1) % stops.length])?.focus();
}

// The organizer's sheets drop from the top bar like the app's other sheets.
export function Sheet({
  label,
  onClose,
  onSubmit,
  width = 340,
  children,
}: {
  label: string;
  onClose: () => void;
  onSubmit?: () => void;
  width?: number;
  children: React.ReactNode;
}) {
  const form = useSheetMotion();
  // Esc and Tab need the focus inside, also when no field asked for it.
  useEffect(() => {
    if (!form.current!.contains(document.activeElement)) form.current!.focus();
  }, [form]);
  // A button that greys out while it works loses the focus, so keys are heard from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!form.current!.contains(e.target as Node)) e.stopPropagation(); // not a shortcut for the page behind
      if (e.key === "Escape") onClose();
      if (e.code === "Tab") {
        e.preventDefault();
        cycleFocus(form.current!, e.shiftKey);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [form, onClose]);
  return (
    <div className="scrim fixed inset-0 z-50 flex items-start justify-center bg-black/10 pt-[72px]" onPointerDown={onClose}>
      <form
        ref={form}
        tabIndex={-1}
        role="dialog"
        aria-label={label}
        className="glass animate-rise relative flex items-start justify-center overflow-clip rounded-[22px] outline-none"
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit?.();
        }}
      >
        <div className="relative flex max-h-[calc(100vh-96px)] max-w-[calc(100vw-32px)] shrink-0 flex-col p-5 [@media(max-height:460px)]:overflow-y-auto" style={{ width }}>
          {children}
        </div>
      </form>
    </div>
  );
}

export const sheetTitle = "text-[17px] font-semibold tracking-[-0.02em] text-ink";
export const sheetButton = "h-8 rounded-full px-4 text-[13px] font-medium transition-[transform,opacity,background-color] active:scale-[0.97] disabled:opacity-40";
export const quietButton = `${sheetButton} bg-surface-2 text-ink hover:bg-surface-3`;
export const primaryButton = `${sheetButton} bg-accent text-accent-ink`;
export const sheetField = "h-8 rounded-[9px] bg-surface-2 px-2.5 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:ring-2 focus:ring-accent/50";

// A button label that changes while it works. Both words hold their place, so the button keeps its width.
export function WorkLabel({ working, idle, busy }: { working: boolean; idle: string; busy: string }) {
  return (
    <span className="grid justify-items-center">
      {[idle, busy].map((text, k) => (
        <span key={text} aria-hidden={working !== !!k} className={`col-start-1 row-start-1 transition-opacity ${working === !!k ? "" : "opacity-0"}`}>
          {text}
        </span>
      ))}
    </span>
  );
}
