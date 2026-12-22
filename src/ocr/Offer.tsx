import { getUI, setUI, useUI } from "../markup/ui";
import { engine } from "../engine/client";
import { get, useStore } from "../store";

const link = "font-medium text-accent transition-opacity hover:opacity-80";

// One quiet sentence where a scan gets in the way, ending in the way out. Nothing downloads
// until the sheet it opens is confirmed.
export function RecognizeOffer({ children }: { children: React.ReactNode }) {
  return (
    <p className="px-5 pb-3 text-[12.5px] leading-snug text-ink-2">
      {children}{" "}
      <button onClick={() => setUI({ ocr: "all" })} className={link}>
        Recognize text…
      </button>
    </p>
  );
}

// Selecting on `page` caught nothing. If the page is a picture of text, say so beside the pointer.
export async function hintIfScan(page: number, y: number) {
  const tab = get().activeTab;
  if (tab === null || get().revision) return;
  const [scan] = await engine.scannedPages(page, 1);
  if (scan !== undefined && get().activeTab === tab) setUI({ hint: { tab, page, y } });
}
export const clearHint = () => void (getUI().hint && setUI({ hint: null }));

export function RecognizeHint({ index, scale }: { index: number; scale: number }) {
  const tab = useStore((s) => s.activeTab);
  const y = useUI((u) => (u.hint?.page === index && u.hint.tab === tab ? u.hint.y : null));
  if (y === null) return null;
  return (
    <div
      role="status"
      className="glass animate-rise absolute left-1/2 z-20 flex h-10 -translate-x-1/2 cursor-default items-center gap-3 rounded-full px-4 text-[13px] whitespace-nowrap text-ink"
      style={{ top: y * scale + 12 }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      This page is a picture of text.
      <button
        className={link}
        onClick={() => setUI({ hint: null, ocr: "page" })}
      >
        Recognize text…
      </button>
    </div>
  );
}
