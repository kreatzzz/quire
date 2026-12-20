export function PanelHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between pr-3 pl-5">
      <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">{title}</h2>
      <div className="flex items-center gap-0.5">{children}</div>
    </header>
  );
}
