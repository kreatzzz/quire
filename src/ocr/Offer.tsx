import { getUI, setUI, useUI } from "../markup/ui";
import { engine } from "../engine/client";
import { get, useStore } from "../store";

const link = "font-medium text-accent transition-opacity hover:opacity-80";
const readNow = () => void import("./auto").then((m) => m.readNow());

export function useRecognition() {
  const tab = useStore((s) => s.activeTab);
  return useUI((u) => (tab === null ? undefined : u.recognition[tab]));
}

// How far reading a scan has come, in words. Nothing when there is nothing to wait for.
export function useReading(): string | null {
  const r = useRecognition();
  if (r?.state === "starting") return "Getting ready to read the scanned pages…";
  return r?.state === "reading" ? `Reading the scanned pages… ${Math.floor((r.done / r.total) * 100)}%` : null;
}

// One quiet sentence where a scan gets in the way: how far reading it is, or a way to start.
export function RecognizeOffer({ children }: { children: React.ReactNode }) {
  const reading = useReading();
  const done = useRecognition()?.state === "done";
  return (
    <p className="tabular px-5 pb-3 text-[12.5px] leading-snug text-ink-2" role="status">
      {reading ?? children}{" "}
      {reading || done ? null : (
        <button onClick={readNow} className={link}>
          Recognize text
        </button>
      )}
    </p>
  );
}

// Selecting on `page` caught nothing. If the page is a picture of text, say so beside the pointer.
export async function hintIfScan(page: number, y: number) {
  const tab = get().activeTab;
  if (tab === null) return;
  const [scan] = await engine.scannedPages(page, 1);
  if (scan !== undefined && get().activeTab === tab) setUI({ hint: { tab, page, y } });
}
export const clearHint = () => void (getUI().hint && setUI({ hint: null }));

export function RecognizeHint({ index, scale }: { index: number; scale: number }) {
  const tab = useStore((s) => s.activeTab);
  const y = useUI((u) => (u.hint?.page === index && u.hint.tab === tab ? u.hint.y : null));
  const reading = useReading() !== null;
  if (y === null) return null;
  return (
    <div
      role="status"
      className="glass animate-rise absolute left-1/2 z-20 flex h-10 -translate-x-1/2 cursor-default items-center gap-3 rounded-full px-4 text-[13px] whitespace-nowrap text-ink"
      style={{ top: y * scale + 12 }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {reading ? "Still reading this page. Try again in a moment." : "This page is a picture of text."}
      {reading ? null : (
        <button
          className={link}
          onClick={() => {
            setUI({ hint: null });
            readNow();
          }}
        >
          Recognize text
        </button>
      )}
    </div>
  );
}
