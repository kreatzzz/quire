// Asks before an action that can't be taken lightly.
import { closeSheet } from "./Host";
import { primaryButton, quietButton, Sheet, sheetTitle } from "./Sheet";
import type { OrganizeSheet } from "./state";

export default function ConfirmSheet({ sheet }: { sheet: Extract<OrganizeSheet, { kind: "confirm" }> }) {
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
