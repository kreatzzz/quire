import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { lastSession, openFavorite, openRecent, restoreSession } from "../actions";
import { favoriteTitle, useFavorites } from "../favorites";
import { openAppSheet } from "../pwa";
import { listRecents, removeRecent, type Recent } from "../recents";
import { isNative } from "../native";
import { openUpdates, useUpdates } from "../updates";
import { openTools } from "../tools/actions";
import { MOD } from "./IconButton";

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
function ago(t: number) {
  const s = (t - Date.now()) / 1000;
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [7, "day"],
    [4.35, "week"],
    [12, "month"],
  ];
  let v = s;
  for (const [n, unit] of steps) {
    if (Math.abs(v) < n) return unit === "second" ? "Just now" : rtf.format(Math.round(v), unit);
    v /= n;
  }
  return rtf.format(Math.round(v), "year");
}

function RecentCard({ r, onOpen, onRemove }: { r: Recent; onOpen: () => void; onRemove: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!r.thumb) return;
    const u = URL.createObjectURL(r.thumb);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [r.thumb]);
  return (
    <div className="group relative">
      <button onClick={onOpen} className="flex w-full flex-col items-center gap-2.5 rounded-[14px] p-2 text-center outline-none">
        <div className="grid h-[150px] w-full place-items-end justify-center">
          {url ? (
            <img
              src={url}
              alt=""
              className="max-h-[150px] max-w-[116px] rounded-[3px] bg-white shadow-paper transition-transform duration-220 group-hover:-translate-y-1 group-active:scale-[0.97]"
            />
          ) : (
            <div className="h-[150px] w-[116px] rounded-[3px] bg-white shadow-paper" />
          )}
        </div>
        <div className="w-full min-w-0">
          <p className="truncate text-[12.5px] text-ink" title={r.name}>
            {r.name.replace(/\.pdf$/i, "")}
          </p>
          <p className="tabular truncate text-[11.5px] text-ink-3">
            {r.page > 0 ? `Page ${r.page + 1} of ${r.pageCount}` : `${r.pageCount} ${r.pageCount === 1 ? "page" : "pages"}`} · {ago(r.openedAt)}
          </p>
        </div>
      </button>
      <button
        onClick={onRemove}
        aria-label={`Remove ${r.name} from recents`}
        className="glass absolute top-1 right-3 grid size-6 place-items-center rounded-full text-ink-2 opacity-0 transition-opacity group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
      >
        <X size={12} strokeWidth={2.5} />
      </button>
    </div>
  );
}

export function EmptyState({ onOpen, error }: { onOpen: () => void; error: string | null }) {
  const [recents, setRecents] = useState<Recent[] | null>(null);
  useEffect(() => {
    void listRecents().then(setRecents);
  }, []);

  const favorites = useFavorites();
  const newer = useUpdates().version !== null;
  // Last session's tabs come back only where files can be reached again (Chromium, the desktop app).
  const [session, setSession] = useState(() => (isNative || "showOpenFilePicker" in window ? lastSession() : null));
  const hasRecents = !!recents?.length || !!favorites?.length;

  return (
    <div className="scroll-quiet h-full overflow-y-auto">
      <div className={`mx-auto flex max-w-[880px] flex-col items-center px-8 ${hasRecents ? "pt-[12vh]" : "min-h-full justify-center"} pb-16`}>
        <h1 className="text-[28px] font-semibold tracking-[-0.025em] text-ink">Quire</h1>
        <p className="mt-1 text-[14px] text-ink-2">A quiet place to read, review and sign PDFs.</p>
        <div className="mt-6 flex gap-2.5">
          <button
            onClick={onOpen}
            className="flex h-10 items-center rounded-full bg-accent px-5 text-[14px] font-medium text-accent-ink shadow-[0_4px_14px_-6px_var(--accent)] transition-transform active:scale-[0.97]"
          >
            Open PDF…
          </button>
          <button onClick={openTools} className="flex h-10 items-center rounded-full bg-surface-2 px-5 text-[14px] font-medium text-ink transition-transform hover:bg-surface-3 active:scale-[0.97]">
            Tools…
          </button>
        </div>
        <p className="mt-3 text-[12px] text-ink-3">or drop a file anywhere · {MOD}O</p>
        {session && (
          <button
            onClick={() => {
              setSession(null);
              void restoreSession(session);
            }}
            className="mt-5 text-[13px] font-medium text-accent transition-opacity hover:opacity-80"
          >
            {session.files.length > 1 ? `Reopen ${session.files.length} documents from last time` : "Reopen your last document"}
          </button>
        )}
        {error && <p className="mt-5 max-w-sm rounded-[12px] bg-bad/10 px-3.5 py-2.5 text-[13px] text-bad">Couldn't open that file: {error}</p>}

        {!!recents?.length && (
          <section className="mt-14 w-full">
            <h2 className="mb-3 px-2 text-[13px] font-medium text-ink-2">Recent</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-x-2 gap-y-4">
              {recents!.map((r) => (
                <RecentCard
                  key={r.key}
                  r={r}
                  onOpen={() => void openRecent(r, onOpen)}
                  onRemove={() => {
                    void removeRecent(r.key);
                    setRecents((list) => list?.filter((x) => x.key !== r.key) ?? null);
                  }}
                />
              ))}
            </div>
          </section>
        )}
        {!!favorites?.length && (
          <section className="mt-10 w-full">
            <h2 className="mb-2 px-2 text-[13px] font-medium text-ink-2">Favorites</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-x-2">
              {favorites.map((f) => (
                <button
                  key={f.id}
                  onClick={() => void openFavorite(f, onOpen)}
                  className="flex min-w-0 items-baseline gap-2 rounded-[9px] px-2 py-1.5 text-left hover:bg-surface-2"
                >
                  <span className="min-w-0 truncate text-[12.5px] text-ink">{favoriteTitle(f)}</span>
                  <span className="min-w-0 shrink-[2] truncate text-[11.5px] text-ink-3">{f.name.replace(/\.pdf$/i, "")}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        <div className="mt-14 flex gap-5 text-[12px] text-ink-3">
          <button onClick={() => openAppSheet()} className="transition-colors hover:text-ink-2">
            Make Quire your PDF app
          </button>
          {isNative && (
            <button onClick={openUpdates} className={`transition-colors ${newer ? "text-accent" : "hover:text-ink-2"}`}>
              {newer ? "Update available" : "Updates"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
