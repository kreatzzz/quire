import { lazy, Suspense, useState } from "react";
import { addFavorite, closeTab, quit, save } from "../actions";
import { set, tabState, useStore } from "../store";

const UpdatesSheet = lazy(() => import("./UpdatesSheet"));
const DefaultAppPrompt = lazy(() => import("./DefaultAppPrompt"));

export const close = () => set({ sheet: null });

// A sheet drops from the top bar, macOS style, over a faint scrim.
export function Sheet({ label, children, onSubmit }: { label: string; children: React.ReactNode; onSubmit: () => void }) {
  return (
    <div className="scrim fixed inset-0 z-50 flex items-start justify-center bg-black/10 pt-[72px]" onPointerDown={close}>
      <form
        role="dialog"
        aria-label={label}
        className="glass animate-rise flex w-[340px] max-w-[calc(100vw-32px)] flex-col rounded-[22px] p-5"
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") close();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {children}
      </form>
    </div>
  );
}

export const button = "h-8 rounded-full px-4 text-[13px] font-medium transition-transform active:scale-[0.97]";

function CloseSheet({ tab, quitting }: { tab: number; quitting?: number[] }) {
  const name = tabState(tab)?.fileName ?? "";
  const [busy, setBusy] = useState(false);
  const done = () => (quitting ? quit([...quitting, tab]) : closeTab(tab, true));
  const saveAndClose = async () => {
    setBusy(true);
    if (await save()) done();
    setBusy(false);
  };
  return (
    <Sheet label="Unsaved changes" onSubmit={() => void saveAndClose()}>
      <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Save changes to “{name.replace(/\.pdf$/i, "")}”?</h2>
      <p className="mt-1 text-[13px] text-ink-2">Your edits are lost if you close without saving.</p>
      <div className="mt-5 flex items-center gap-2">
        <button type="button" onClick={done} className={`${button} mr-auto pl-0 text-ink-2 hover:text-ink`}>
          Don't Save
        </button>
        <button type="button" onClick={close} className={`${button} bg-surface-2 text-ink`}>
          Cancel
        </button>
        <button autoFocus disabled={busy} className={`${button} bg-accent text-accent-ink`}>
          Save…
        </button>
      </div>
    </Sheet>
  );
}

function FavoriteSheet() {
  const label = useStore((s) => s.info?.pages[s.page]?.label ?? String(s.page + 1));
  const [title, setTitle] = useState("");
  return (
    <Sheet
      label="Add to Favorites"
      onSubmit={() => {
        close();
        void addFavorite(title);
      }}
    >
      <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Add to Favorites</h2>
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={`Page ${label}`}
        aria-label="Name"
        className="mt-4 h-10 w-full rounded-[10px] bg-surface-2 px-3 text-[14px] text-ink outline-none placeholder:text-ink-3 focus:ring-2 focus:ring-accent/50"
        style={{ userSelect: "text" }}
      />
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={close} className={`${button} bg-surface-2 text-ink`}>
          Cancel
        </button>
        <button className={`${button} bg-accent text-accent-ink`}>Add</button>
      </div>
    </Sheet>
  );
}

export function TabSheets() {
  const sheet = useStore((s) => s.sheet);
  if (sheet?.kind === "close") return <CloseSheet key={sheet.tab} tab={sheet.tab} quitting={sheet.quitting} />;
  if (sheet?.kind === "favorite") return <FavoriteSheet />;
  if (sheet?.kind === "updates" || sheet?.kind === "default-app")
    return (
      <Suspense fallback={null}>
        {sheet.kind === "updates" ? <UpdatesSheet /> : <DefaultAppPrompt />}
      </Suspense>
    );
  return null;
}
