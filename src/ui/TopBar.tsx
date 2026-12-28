import { ChevronLeft, Command, Download, FolderOpen, LayoutGrid, Printer, Redo2, Undo2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { closeRevision, closeTab, moveTab, print, redo, save, switchTab, undo } from "../actions";
import { set, useStore, type Tab } from "../store";
import { openTools } from "../tools/actions";
import { IconButton, MOD } from "./IconButton";
import { worst, type Verdict } from "./sigStatus";
import { UpdateButton } from "./UpdateButton";
import { ViewMenuButtons } from "./ViewMenu";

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
      className={`glass animate-fade flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium whitespace-nowrap transition-transform active:scale-[0.97] ${seal.cls}`}
    >
      {seal.text}
      {sigs.length > 1 && <span className="tabular text-ink-3">{sigs.length}</span>}
    </button>
  );
}

const TAB_MIME = "application/x-quire-tab";

function TabButton({ tab, index, afterActive }: { tab: Tab; index: number; afterActive: boolean }) {
  const active = useStore((s) => s.activeTab === tab.id);
  const name = useStore((s) => (active ? s.fileName : tab.name));
  const dirty = useStore((s) => (active ? s.history.dirty : tab.dirty));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  const title = name.replace(/\.pdf$/i, "");

  return (
    <div
      ref={ref}
      role="tab"
      aria-selected={active}
      draggable
      onDragStart={(e) => e.dataTransfer.setData(TAB_MIME, String(tab.id))}
      onDragOver={(e) => e.dataTransfer.types.includes(TAB_MIME) && e.preventDefault()}
      onDrop={(e) => {
        const id = Number(e.dataTransfer.getData(TAB_MIME));
        if (id) moveTab(id, index);
      }}
      onAuxClick={(e) => e.button === 1 && closeTab(tab.id)}
      className={`group relative flex h-8 w-[168px] min-w-[88px] shrink items-center rounded-full transition-colors ${
        active ? "bg-ink/[0.07] text-ink dark:bg-white/[0.12]" : "text-ink-2 hover:bg-ink/[0.04] hover:text-ink"
      }`}
    >
      {/* Hairline between two inactive tabs, as in Safari. */}
      {index > 0 && !active && !afterActive && <span aria-hidden className="absolute top-2 -left-px h-4 w-px bg-ink/10 group-hover:opacity-0" />}
      <button onClick={() => switchTab(tab.id)} title={name} className="flex h-full min-w-0 flex-1 items-center justify-center gap-1.5 px-7 outline-none">
        <span className="min-w-0 truncate text-[12.5px] font-medium">{title}</span>
        {dirty && <span className="shrink-0 text-[11px] text-ink-3">Edited</span>}
      </button>
      <button
        onClick={() => closeTab(tab.id)}
        aria-label={`Close ${title}`}
        title="Close tab"
        className="absolute right-1 grid size-6 place-items-center rounded-full text-ink-3 transition-colors hover:bg-ink/[0.08] hover:text-ink"
      >
        <X size={12} strokeWidth={2} />
      </button>
    </div>
  );
}

// Safari-style compact tabs inside the left capsule, only with two or more documents.
function TabStrip() {
  const tabs = useStore((s) => s.tabs);
  const activeTab = useStore((s) => s.activeTab);
  return (
    <div role="tablist" aria-label="Open documents" className="flex min-w-0 items-center overflow-x-auto [scrollbar-width:none]">
      {tabs.map((t, i) => (
        <TabButton key={t.id} tab={t} index={i} afterActive={tabs[i - 1]?.id === activeTab} />
      ))}
    </div>
  );
}

export function TopBar({ onOpen }: { onOpen: () => void }) {
  const name = useStore((s) => s.fileName);
  const pages = useStore((s) => s.info?.pageCount ?? 0);
  const history = useStore((s) => s.history);
  const revision = useStore((s) => s.revision);
  const tabbed = useStore((s) => s.tabs.length > 1);

  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex h-[60px] items-center gap-2.5 px-3">
      {tabbed ? (
        <div className="glass pointer-events-auto flex h-10 max-w-[min(64vw,980px)] min-w-0 items-center gap-1 rounded-full px-1">
          <IconButton icon={FolderOpen} label="Open in new tab" shortcut={`${MOD}T`} size="sm" className="rounded-full" onClick={onOpen} />
          <TabStrip />
        </div>
      ) : (
        <div className="glass pointer-events-auto flex h-10 min-w-0 items-center gap-1.5 rounded-full pr-4 pl-1">
          <IconButton icon={FolderOpen} label="Open" shortcut={`${MOD}O`} size="sm" className="rounded-full" onClick={onOpen} />
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 truncate text-[13px] font-medium text-ink" title={name}>
              {name.replace(/\.pdf$/i, "")}
            </span>
            <span className="tabular shrink-0 text-[12px] text-ink-3">{pages} {pages === 1 ? "page" : "pages"}</span>
          </div>
          {history.dirty && <span className="shrink-0 text-[12px] text-ink-3">· Edited</span>}
        </div>
      )}

      {!revision && (
        <button
          onClick={openTools}
          aria-label="Tools"
          title={`Tools  ${MOD}E`}
          className="glass pointer-events-auto flex h-10 shrink-0 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium text-ink transition-transform active:scale-[0.97]"
        >
          <LayoutGrid size={16} strokeWidth={1.6} className="text-ink/75" />
          <span className="max-[900px]:hidden">Tools</span>
        </button>
      )}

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

      <div className="pointer-events-auto flex shrink-0 items-center gap-2.5">
        <UpdateButton className="glass animate-fade h-10 rounded-full px-4 text-[13px] text-accent" />
        <SignatureSeal />
        <div className="glass flex h-10 items-center gap-0.5 rounded-full px-1">
          <IconButton icon={Undo2} label="Undo" shortcut={`${MOD}Z`} size="sm" className="rounded-full" disabled={!history.canUndo} onClick={() => void undo()} />
          <IconButton icon={Redo2} label="Redo" shortcut={`${MOD}⇧Z`} size="sm" className="rounded-full" disabled={!history.canRedo} onClick={() => void redo()} />
        </div>
        <div className="glass flex h-10 items-center gap-0.5 rounded-full px-1">
          <ViewMenuButtons />
          <IconButton icon={Printer} label="Print" shortcut={`${MOD}P`} size="sm" className="rounded-full" onClick={() => void print()} />
          <IconButton icon={Download} label="Save a copy" shortcut={`${MOD}S`} size="sm" className="rounded-full" onClick={() => void save()} />
          <IconButton icon={Command} label="Commands" shortcut={`${MOD}K`} size="sm" className="rounded-full" onClick={() => set({ palette: true })} />
        </div>
      </div>
    </header>
  );
}
