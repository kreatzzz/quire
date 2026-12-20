import { lazy, Suspense, useEffect } from "react";
import { get, toast, useStore } from "../store";
import { getUI, useUI } from "./ui";

// Heavy pieces load only when first used.
const OcrSheet = lazy(() => import("../ocr/OcrSheet"));
const ReadAloud = lazy(() => import("../speech/ReadAloud"));

export async function readAloud() {
  const r = await import("../speech/reader");
  if (!r.start()) toast("This browser can't read aloud", "warn");
}

// Alt+R reads the page or the selection, or pauses. (Single letters belong to tools.)
function onKey(e: KeyboardEvent) {
  if (!e.altKey || e.metaKey || e.ctrlKey || e.code !== "KeyR" || get().status !== "ready") return;
  if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
  e.preventDefault();
  if (getUI().reading) void import("../speech/reader").then((r) => r.togglePause());
  else void readAloud();
}

export function MarkupHost() {
  const ocr = useUI((u) => u.ocr);
  const reading = useUI((u) => u.reading);
  // Reading follows one document: closing or switching it ends reading.
  const doc = useStore((s) => (s.status === "ready" ? s.activeTab : null));
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (getUI().reading) void import("../speech/reader").then((r) => r.close());
  }, [doc]);
  return (
    <Suspense fallback={null}>
      {ocr ? <OcrSheet /> : null}
      {reading ? <ReadAloud /> : null}
    </Suspense>
  );
}
