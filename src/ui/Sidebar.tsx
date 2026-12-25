import { Bookmark, Files, Info, MessageSquareText, Search, ShieldCheck, TableOfContents } from "lucide-react";
import { lazy, Suspense, useRef } from "react";
import { set, useStore, type Panel } from "../store";
import { IconButton, MOD } from "./IconButton";
import { AnnotationsPanel } from "./panels/AnnotationsPanel";
import { ComparePanelHost } from "../compare/PanelHost";
import { FavoritesPanel } from "./panels/FavoritesPanel";
import { InfoPanel } from "./panels/InfoPanel";
import { OutlinePanel } from "./panels/OutlinePanel";
import { PagesPanel } from "./panels/PagesPanel";
import { SearchPanel } from "./panels/SearchPanel";

const SignaturesPanel = lazy(() => import("./panels/SignaturesPanel").then((m) => ({ default: m.SignaturesPanel })));

const PANEL_WIDTH = 312;

// How much of the window's left side an open panel covers; pages centre in the rest.
export const useInset = () => useStore((s) => (s.panel && !s.presenting ? PANEL_WIDTH + 68 : 0));

const ITEMS: { id: Panel; label: string; icon: typeof Files; shortcut?: string }[] = [
  { id: "pages", label: "Pages", icon: Files },
  { id: "outline", label: "Contents", icon: TableOfContents },
  { id: "search", label: "Find", icon: Search, shortcut: `${MOD}F` },
  { id: "annotations", label: "Comments & marks", icon: MessageSquareText },
  { id: "signatures", label: "Signatures", icon: ShieldCheck },
  { id: "favorites", label: "Favorites", icon: Bookmark },
  { id: "info", label: "Document info", icon: Info },
];

const PANELS: Record<Panel, React.ComponentType> = {
  pages: PagesPanel,
  outline: OutlinePanel,
  search: SearchPanel,
  annotations: AnnotationsPanel,
  signatures: SignaturesPanel,
  info: InfoPanel,
  favorites: FavoritesPanel,
  compare: ComparePanelHost, // opened by "Compare with…", not from the rail
};

export function Rail() {
  const panel = useStore((s) => s.panel);
  return (
    <nav aria-label="Panels" className="glass absolute top-1/2 left-3 z-30 flex -translate-y-1/2 flex-col gap-1 rounded-[22px] p-1">
      {ITEMS.map((it) => (
        <div key={it.id} className="relative">
          <IconButton
            icon={it.icon}
            label={it.label}
            shortcut={it.shortcut}
            active={panel === it.id}
            className="rounded-full"
            onClick={() => set({ panel: panel === it.id ? null : it.id })}
          />
        </div>
      ))}
    </nav>
  );
}

export function Sidebar() {
  const panel = useStore((s) => s.panel);
  // Panels hold per-document state (thumbnails, lists), so each tab gets fresh ones.
  const tab = useStore((s) => s.activeTab);
  // Keep the last panel mounted while the card fades out.
  const last = useRef(panel);
  if (panel) last.current = panel;
  const Body = last.current ? PANELS[last.current] : null;
  return (
    <aside
      aria-label="Side panel"
      inert={!panel}
      className={`glass absolute top-[60px] bottom-3 left-[68px] z-20 overflow-hidden rounded-[22px] transition duration-300 ${
        panel ? "translate-x-0 scale-100 opacity-100" : "pointer-events-none -translate-x-4 scale-[0.98] opacity-0"
      }`}
      style={{ width: PANEL_WIDTH }}
    >
      <Suspense fallback={null}>{Body && <Body key={`${tab}:${last.current}`} />}</Suspense>
    </aside>
  );
}
