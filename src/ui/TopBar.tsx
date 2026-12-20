import { ChevronLeft, Command, Download, FolderOpen, Printer, Redo2, Undo2 } from "lucide-react";
import { closeRevision, print, redo, save, undo } from "../actions";
import { set, useStore } from "../store";
import { IconButton, MOD } from "./IconButton";
import { worst, type Verdict } from "./sigStatus";
import { ViewMenuButton } from "./ViewMenu";

const SEAL: Record<Verdict, { text: string; cls: string }> = {
  valid: { text: "Signed", cls: "text-ok" },
  caution: { text: "Signature needs review", cls: "text-warn-text" },
  invalid: { text: "Invalid signature", cls: "text-bad" },
};

export function SignatureSeal() {
  const sigs = useStore((s) => s.signatures);
  const verifying = useStore((s) => s.verifying);
  const open = useStore((s) => s.panel === "signatures");
  if (verifying && !sigs) {
    return <span className="glass flex h-10 items-center rounded-full px-4 text-[12.5px] text-ink-2">Checking signatures…</span>;
  }
  if (!sigs?.length) return null;
  const seal = SEAL[worst(sigs)];
  return (
    <button
      onClick={() => set((s) => ({ panel: s.panel === "signatures" ? null : "signatures" }))}
      aria-pressed={open}
      className={`glass animate-rise flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium transition-transform active:scale-[0.97] ${seal.cls}`}
    >
      {seal.text}
      {sigs.length > 1 && <span className="tabular text-ink-3">{sigs.length}</span>}
    </button>
  );
}

export function TopBar({ onOpen }: { onOpen: () => void }) {
  const name = useStore((s) => s.fileName);
  const pages = useStore((s) => s.info?.pageCount ?? 0);
  const history = useStore((s) => s.history);
  const revision = useStore((s) => s.revision);

  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex h-[60px] items-center gap-2.5 px-3">
      <div className="glass pointer-events-auto flex h-10 min-w-0 items-center gap-1.5 rounded-full pr-4 pl-1">
        <IconButton icon={FolderOpen} label="Open" shortcut={`${MOD}O`} size="sm" className="rounded-full" onClick={onOpen} />
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 truncate text-[13px] font-medium text-ink" title={name}>
            {name.replace(/\.pdf$/i, "")}
          </span>
          <span className="tabular shrink-0 text-[12px] text-ink-3">{pages} pages</span>
        </div>
        {history.dirty && <span className="shrink-0 text-[12px] text-ink-3">· Edited</span>}
      </div>

      {revision && (
        <div className="glass pointer-events-auto absolute left-1/2 flex h-10 -translate-x-1/2 items-center gap-1 rounded-full pr-4 pl-1 text-[12.5px]">
          <button
            onClick={() => void closeRevision()}
            className="flex h-8 items-center gap-0.5 rounded-full pr-3 pl-1.5 font-medium text-accent hover:bg-accent/10"
          >
            <ChevronLeft size={16} strokeWidth={2} /> Current
          </button>
          <span className="max-w-[40vw] truncate text-ink-2">{revision.label}</span>
        </div>
      )}

      <div className="flex-1" />

      <div className="pointer-events-auto flex items-center gap-2.5">
        <SignatureSeal />
        <div className="glass flex h-10 items-center gap-0.5 rounded-full px-1">
          <IconButton icon={Undo2} label="Undo" shortcut={`${MOD}Z`} size="sm" className="rounded-full" disabled={!history.canUndo} onClick={() => void undo()} />
          <IconButton icon={Redo2} label="Redo" shortcut={`${MOD}⇧Z`} size="sm" className="rounded-full" disabled={!history.canRedo} onClick={() => void redo()} />
        </div>
        <div className="glass flex h-10 items-center gap-0.5 rounded-full px-1">
          <ViewMenuButton />
          <IconButton icon={Printer} label="Print" shortcut={`${MOD}P`} size="sm" className="rounded-full" onClick={() => void print()} />
          <IconButton icon={Download} label="Save a copy" shortcut={`${MOD}S`} size="sm" className="rounded-full" onClick={() => void save()} />
          <IconButton icon={Command} label="Commands" shortcut={`${MOD}K`} size="sm" className="rounded-full" onClick={() => set({ palette: true })} />
        </div>
      </div>
    </header>
  );
}
