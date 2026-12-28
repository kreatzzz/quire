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
  return (
    <div className="scrim fixed inset-0 z-50 flex items-start justify-center bg-black/10 pt-[72px]" onPointerDown={onClose}>
      <form
        role="dialog"
        aria-label={label}
        className="glass animate-rise flex max-h-[calc(100vh-96px)] max-w-[calc(100vw-32px)] flex-col rounded-[22px] p-5"
        style={{ width }}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onClose();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit?.();
        }}
      >
        {children}
      </form>
    </div>
  );
}

export const sheetTitle = "text-[17px] font-semibold tracking-[-0.02em] text-ink";
export const sheetButton = "h-8 rounded-full px-4 text-[13px] font-medium transition-transform active:scale-[0.97] disabled:opacity-40";
export const quietButton = `${sheetButton} bg-surface-2 text-ink hover:bg-surface-3`;
export const primaryButton = `${sheetButton} bg-accent text-accent-ink`;
export const sheetField = "h-8 rounded-[9px] bg-surface-2 px-2.5 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:ring-2 focus:ring-accent/50";
