import { useEffect, useRef, useState } from "react";
import { get, toast, useStore } from "../store";
import { Segmented } from "../ui/IconButton";
import { getUI, setUI } from "../markup/ui";
import { cachedLangs, ENGINE_MB, LANGS, recognize } from "./ocr";

const button = "h-8 rounded-full px-4 text-[13px] font-medium transition-transform active:scale-[0.97] disabled:opacity-40";
const LANG_KEY = "quire:ocr-lang";

export default function OcrSheet() {
  const page = useStore((s) => s.page);
  const count = useStore((s) => s.info?.pageCount ?? 1);
  const [scope, setScope] = useState(() => getUI().ocr || "page");
  const [lang, setLang] = useState(() => localStorage.getItem(LANG_KEY) ?? "eng");
  const [have, setHave] = useState<{ engine: boolean; langs: Set<string> } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    void cachedLangs().then(setHave);
  }, []);
  // Closing the sheet stops a run.
  useEffect(() => () => abort.current?.abort(), []);

  const close = () => setUI({ ocr: false });
  const need = have ? (have.engine ? 0 : ENGINE_MB) + (have.langs.has(lang) ? 0 : (LANGS.find((l) => l.code === lang)?.mb ?? 2)) : null;

  const run = async () => {
    localStorage.setItem(LANG_KEY, lang);
    const ctl = new AbortController();
    abort.current = ctl;
    const pages = scope === "page" ? [get().page] : Array.from({ length: count }, (_, i) => i);
    try {
      const r = await recognize({ pages, lang, signal: ctl.signal, onStatus: setStatus });
      close();
      if (r.pages) toast(`Text recognized on ${r.pages} page${r.pages > 1 ? "s" : ""} (${r.words} words)`, "ok");
      else if (r.skipped) toast(r.skipped > 1 ? "These pages already have text" : "This page already has text");
      else toast("No text found");
    } catch (e) {
      if (ctl.signal.aborted) return;
      setStatus(null);
      toast(`Text recognition stopped: ${e instanceof Error ? e.message : e}`, "warn");
    } finally {
      abort.current = null;
    }
  };

  return (
    <div className="scrim fixed inset-0 z-50 flex items-start justify-center bg-black/10 pt-[72px]" onPointerDown={() => !status && close()}>
      <form
        role="dialog"
        aria-label="Recognize text"
        className="glass animate-rise flex w-[360px] max-w-[calc(100vw-32px)] flex-col rounded-[22px] p-5"
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") close();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!status) void run();
        }}
      >
        <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Recognize text</h2>
        <p className="mt-1 text-[13px] text-ink-2">Adds an invisible text layer to scanned pages, so you can search, select and copy their text.</p>
        <div className="mt-4 grid grid-cols-[72px_1fr] items-center gap-x-3 gap-y-2.5 text-[13px]">
          <span className="text-ink-2">Pages</span>
          <Segmented
            label="Pages"
            value={scope}
            onChange={setScope}
            options={[
              { id: "page", label: `Page ${page + 1}` },
              { id: "all", label: `All ${count}` },
            ]}
          />
          <span className="text-ink-2">Language</span>
          <select
            value={lang}
            disabled={!!status}
            onChange={(e) => setLang(e.target.value)}
            className="h-7 rounded-[9px] bg-surface-2 px-2 text-[13px] font-medium text-ink outline-none focus:ring-2 focus:ring-accent/40"
          >
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        <p className="mt-3 min-h-[18px] text-[12px] text-ink-3" aria-live="polite">
          {status ??
            (need === null
              ? ""
              : need > 0
                ? `Downloads about ${Math.round(need * 10) / 10} MB from jsDelivr the first time, then works offline.`
                : "Ready to use offline.")}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={close /* unmounting stops a run */} className={`${button} bg-surface-2 text-ink`}>
            {status ? "Stop" : "Cancel"}
          </button>
          <button autoFocus disabled={!!status} className={`${button} bg-accent text-accent-ink`}>
            Recognize
          </button>
        </div>
      </form>
    </div>
  );
}
