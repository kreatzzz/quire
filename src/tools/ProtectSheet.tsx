// "Add a password": saves an encrypted copy. The open document stays as it is.
import { useState } from "react";
import { closeSheet } from "../organize/Host";
import { primaryButton, quietButton, Sheet, sheetField, sheetTitle, WorkLabel } from "../organize/Sheet";
import { useStore } from "../store";
import { protect } from "./actions";

export default function ProtectSheet() {
  const signed = useStore((s) => !!s.signatures?.length);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const differs = !!again && again !== password;

  const save = async () => {
    if (!password || again !== password) return;
    setBusy(true);
    const problem = await protect(password);
    setBusy(false);
    if (problem === null) closeSheet();
    else setError(problem ?? null);
  };

  return (
    <Sheet label="Add a password" onClose={closeSheet} onSubmit={() => void save()}>
      <h2 className={sheetTitle}>Add a password</h2>
      <p className="mt-1 text-[13px] text-ink-2">Saves a copy that can't be opened without it.</p>
      <div className="mt-4 flex flex-col gap-2">
        <input autoFocus type="password" autoComplete="new-password" maxLength={64} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" aria-label="Password" className={sheetField} />
        <input type="password" autoComplete="new-password" maxLength={64} value={again} onChange={(e) => setAgain(e.target.value)} placeholder="Type it again" aria-label="Password again" className={sheetField} />
      </div>
      <p role="status" className={`mt-3 text-[12px] ${differs || error ? "text-warn-text" : "text-ink-3"}`}>
        <span key={differs ? "differs" : (error ?? "note")} className="animate-fade">
          {differs ? "The passwords don't match." : (error ?? "Keep it somewhere safe. Nobody can recover a forgotten password.")}
        </span>
      </p>
      {signed && <p className="mt-2 text-[12px] text-warn-text">The copy is rewritten, so its signatures will no longer verify.</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={closeSheet} className={quietButton}>
          Cancel
        </button>
        <button disabled={busy || !password || again !== password} className={primaryButton}>
          <WorkLabel working={busy} idle="Save copy…" busy="Saving…" />
        </button>
      </div>
    </Sheet>
  );
}
