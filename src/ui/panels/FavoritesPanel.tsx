import { Pencil, Plus, X } from "lucide-react";
import { useState } from "react";
import { openFavorite, tabRecent } from "../../actions";
import { favoriteTitle, groupFavorites, putFavorite, removeFavorite, useFavorites, type Favorite } from "../../favorites";
import { set, useStore } from "../../store";
import { IconButton, MOD } from "../IconButton";
import { PanelHeader } from "./PanelHeader";

const pickFile = () => window.dispatchEvent(new Event("quire:open"));

export function FavoriteRow({ f, onOpen }: { f: Favorite; onOpen: () => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(f.title);
  const commit = () => {
    setEditing(false);
    if (draft.trim() !== f.title) void putFavorite({ ...f, title: draft.trim() });
  };

  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        placeholder={`Page ${f.label}`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            setDraft(f.title);
            setEditing(false);
          }
        }}
        aria-label="Favorite name"
        className="h-8 w-full rounded-[9px] bg-surface-2 px-2 text-[12.5px] text-ink outline-none placeholder:text-ink-3 focus:ring-2 focus:ring-accent/50"
        style={{ userSelect: "text" }}
      />
    );
  }
  return (
    <div className="group relative flex items-center rounded-md hover:bg-surface-2">
      <button onClick={onOpen} className="flex min-w-0 flex-1 items-baseline gap-2 px-2 py-1.5 text-left">
        <span className="min-w-0 truncate text-[12.5px] text-ink">{favoriteTitle(f)}</span>
        {f.title && <span className="tabular shrink-0 text-[11.5px] text-ink-3">Page {f.label}</span>}
      </button>
      <div className="flex shrink-0 items-center pr-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        <IconButton icon={Pencil} label="Rename" size="sm" className="size-6! rounded-full" onClick={() => setEditing(true)} />
        <IconButton icon={X} label="Remove from Favorites" size="sm" className="size-6! rounded-full" onClick={() => void removeFavorite(f.id)} />
      </div>
    </div>
  );
}

export function FavoritesPanel() {
  const list = useFavorites();
  const current = useStore((s) => (s.activeTab === null ? null : tabRecent(s.activeTab)));
  const groups = groupFavorites(list ?? [], current);

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Favorites">
        <IconButton icon={Plus} label="Add this page" shortcut={`${MOD}D`} size="sm" className="rounded-full" onClick={() => set({ sheet: { kind: "favorite" } })} />
      </PanelHeader>
      <div className="scroll-quiet flex-1 overflow-y-auto px-2 pb-4">
        {list && list.length === 0 && (
          <p className="px-2 py-6 text-center text-[12.5px] leading-relaxed text-ink-3">
            No favorites yet. Press <span className="text-ink-2">{MOD}D</span> to keep the current page here.
          </p>
        )}
        {groups.map((g) => (
          <section key={g.file} className="pb-2">
            <h3 className="truncate px-2 pt-2 pb-1 text-[11.5px] font-medium text-ink-2" title={g.name}>
              {g.name.replace(/\.pdf$/i, "")}
            </h3>
            {g.items.map((f) => (
              <FavoriteRow key={f.id} f={f} onOpen={() => void openFavorite(f, pickFile)} />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
