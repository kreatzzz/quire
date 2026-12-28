// "Reduce file size": a compacted copy, with the sizes in plain words.
import { useEffect, useState } from "react";
import { engine } from "../engine/client";
import { get, toast, useStore } from "../store";
import { baseName, formatBytes, saveAs } from "./files";
import { closeSheet } from "./Host";
import { primaryButton, quietButton, Sheet, sheetTitle } from "./Sheet";

type Result = { before: number; data: Uint8Array } | { error: string };

export default function OptimizeSheet() {
  const [result, setResult] = useState<Result | null>(null);
  const signed = useStore((s) => s.signatures?.length ?? 0);

  useEffect(() => {
    let live = true;
    engine.optimize().then(
      (r) => live && setResult(r),
      (e: Error) => live && setResult({ error: e.message }),
    );
    return () => {
      live = false;
    };
  }, []);

  const ok = result && "data" in result ? result : null;
  const saved = ok ? ok.before - ok.data.length : 0;
  const worth = ok && saved / ok.before >= 0.02;

  const save = async () => {
    if (!ok) return;
    try {
      if (!(await saveAs(ok.data, `${baseName(get().fileName)} (reduced).pdf`))) return;
      closeSheet();
      toast("Saved reduced copy", "ok");
    } catch {
      toast("Couldn't save there. Try another folder.", "warn");
    }
  };

  return (
    <Sheet label="Reduce file size" onClose={closeSheet} onSubmit={() => void save()}>
      <h2 className={sheetTitle}>Reduce file size</h2>
      <p key={result ? "done" : "working"} className="mt-1 min-h-[38px] text-[13px] text-ink-2">
        {!result
          ? "Compressing…"
          : "error" in result
            ? <span className="text-warn-text">Couldn't reduce this file: {result.error}</span>
            : worth
              ? `${formatBytes(ok!.before)} now. The reduced copy is ${formatBytes(ok!.data.length)}, ${Math.round((saved / ok!.before) * 100)}% smaller.`
              : `This file is already compact at ${formatBytes(ok!.before)}. A reduced copy would save almost nothing.`}
      </p>
      <p className="mt-2 text-[12px] text-ink-3">Removes unused objects, compresses images, fonts and page content, and keeps only the font glyphs in use. The document stays open as it is.</p>
      {signed > 0 && (
        <p className="mt-2 text-[12px] text-warn-text">
          The copy is rewritten, so its {signed === 1 ? "signature" : `${signed} signatures`} will no longer verify.
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={closeSheet} className={quietButton}>
          {worth ? "Cancel" : "Done"}
        </button>
        {worth && (
          <button autoFocus className={`${primaryButton} animate-fade`}>
            Save copy…
          </button>
        )}
      </div>
    </Sheet>
  );
}
