import { useState } from "react";
import { setUI } from "../markup/ui";
import { useStore } from "../store";
import { Switch } from "../ui/IconButton";
import { Group, Row } from "../ui/Rows";
import { autoRead, language, readNow, setAutoRead, setLanguage, stop } from "./auto";
import { LANGS } from "./ocr";
import { useRecognition } from "./Offer";

const button = "h-8 rounded-full px-4 text-[13px] font-medium transition-transform active:scale-[0.97]";
const close = () => setUI({ ocr: false });

// Settings and progress. Reading goes on in the background whether this is open or not.
export default function OcrSheet() {
  const r = useRecognition();
  const hasDoc = useStore((s) => s.status === "ready");
  const [auto, setAuto] = useState(autoRead);
  const [lang, setLang] = useState(language);
  const { name, mb } = LANGS.find((l) => l.code === lang) ?? LANGS[0];
  const busy = r?.state === "starting" || r?.state === "reading";

  const status =
    r?.state === "starting"
      ? mb
        ? `Getting ${name}…`
        : "Getting ready…"
      : r?.state === "reading"
        ? `${r.done} of ${r.total} pages done. You can close this and keep reading.`
        : r?.state === "done"
          ? "Every scanned page in this document has been read."
          : r
            ? "This document has scanned pages that haven't been read."
            : hasDoc
              ? "This document has no scanned pages."
              : "";

  return (
    <div className="scrim fixed inset-0 z-50 flex items-start justify-center bg-black/10 pt-[72px]" onPointerDown={close}>
      <form
        role="dialog"
        aria-label="Text recognition"
        className="glass animate-rise flex w-[360px] max-w-[calc(100vw-32px)] flex-col rounded-[22px] p-5"
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") close();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Text recognition</h2>
        <p className="mt-1 text-[13px] text-ink-2">Quire reads scanned pages on this device, so you can search, select and copy their text.</p>
        <Group className="mt-4">
          <Row className="justify-between">
            <span className="text-[13.5px] text-ink">Read scans automatically</span>
            <Switch
              label="Read scans automatically"
              checked={auto}
              onChange={(on) => {
                setAuto(on);
                setAutoRead(on);
              }}
            />
          </Row>
          <Row className="justify-between">
            <span className="text-[13.5px] text-ink">Language</span>
            <select
              aria-label="Language"
              value={lang}
              onChange={(e) => {
                setLang(e.target.value);
                void setLanguage(e.target.value);
              }}
              className="h-7 rounded-[9px] bg-surface-2 px-2 text-[13px] font-medium text-ink outline-none focus:ring-2 focus:ring-accent/40"
            >
              {LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </Row>
        </Group>
        <p className="tabular mt-3 min-h-[1lh] text-[12px] text-ink-2" role="status">
          {status}
        </p>
        <div className="mt-4 flex items-center justify-end gap-2">
          {busy || r?.state === "off" ? (
            <button type="button" onClick={busy ? stop : readNow} className={`${button} mr-auto pl-0 text-ink-2 hover:text-ink`}>
              {busy ? "Stop" : "Read now"}
            </button>
          ) : null}
          <button autoFocus className={`${button} bg-accent text-accent-ink`}>
            Done
          </button>
        </div>
      </form>
    </div>
  );
}
