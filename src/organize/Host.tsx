// Mounts the organizer's sheets and crop mode. The heavier ones load on first use.
import { lazy, Suspense, useDeferredValue } from "react";
import { primaryButton, quietButton, Sheet, sheetTitle } from "./Sheet";
import { setOrg, useOrg, type OrganizeSheet } from "./state";

const CombineSheet = lazy(() => import("./CombineSheet"));
const SplitSheet = lazy(() => import("./SplitSheet"));
const OptimizeSheet = lazy(() => import("./OptimizeSheet"));
const ToolsSheet = lazy(() => import("../tools/ToolsSheet"));
const PicturesSheet = lazy(() => import("../tools/PicturesSheet"));
const ExportSheet = lazy(() => import("../tools/ExportSheet"));
const NumbersSheet = lazy(() => import("../tools/NumbersSheet"));
const WatermarkSheet = lazy(() => import("../tools/WatermarkSheet"));
const ProtectSheet = lazy(() => import("../tools/ProtectSheet"));
const CropOverlay = lazy(() => import("./CropOverlay"));

export const closeSheet = () => setOrg({ sheet: null });

function ConfirmSheet({ sheet }: { sheet: Extract<OrganizeSheet, { kind: "confirm" }> }) {
  const answer = (ok: boolean) => {
    closeSheet();
    sheet.resolve(ok);
  };
  return (
    <Sheet label={sheet.title} onClose={() => answer(false)} onSubmit={() => answer(true)}>
      <h2 className={sheetTitle}>{sheet.title}</h2>
      <p className="mt-1 text-[13px] text-ink-2">{sheet.body}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={() => answer(false)} className={quietButton}>
          Cancel
        </button>
        <button autoFocus className={primaryButton}>
          {sheet.action}
        </button>
      </div>
    </Sheet>
  );
}

export function OrganizeHost() {
  // The current sheet stays until the next one has loaded, so one turns into the other. Closing is immediate.
  const wanted = useOrg((s) => s.sheet);
  const ready = useDeferredValue(wanted);
  const sheet = wanted && ready;
  const crop = useOrg((s) => s.crop);
  return (
    <Suspense fallback={null}>
      {sheet?.kind === "confirm" && <ConfirmSheet key={sheet.title} sheet={sheet} />}
      {sheet?.kind === "combine" && <CombineSheet initial={sheet.files} />}
      {sheet?.kind === "split" && <SplitSheet />}
      {sheet?.kind === "optimize" && <OptimizeSheet />}
      {sheet?.kind === "tools" && <ToolsSheet />}
      {sheet?.kind === "pictures" && <PicturesSheet initial={sheet.files} />}
      {sheet?.kind === "export" && <ExportSheet />}
      {sheet?.kind === "numbers" && <NumbersSheet />}
      {sheet?.kind === "watermark" && <WatermarkSheet />}
      {sheet?.kind === "protect" && <ProtectSheet />}
      {crop && <CropOverlay key={crop.page} page={crop.page} />}
    </Suspense>
  );
}
