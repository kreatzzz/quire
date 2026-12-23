import { useEffect, useState } from "react";
import { checkForUpdates, openRelease, setAutoUpdate, useUpdates } from "../updates";
import { Switch } from "./IconButton";
import { Group, Row } from "./Rows";
import { button, close, Sheet } from "./TabSheets";
import { UpdateButton } from "./UpdateButton";

export default function UpdatesSheet() {
  const { auto, step, version } = useUpdates();
  const [current, setCurrent] = useState("");
  useEffect(() => {
    void import("@tauri-apps/api/app").then(({ getVersion }) => getVersion()).then(setCurrent);
  }, []);

  const status = version
    ? `Quire ${version} is available.`
    : step === "checking"
      ? "Checking…"
      : step === "unreachable"
        ? "Couldn't check for updates. Try again later."
        : step === "current"
          ? "Quire is up to date."
          : "";

  return (
    <Sheet label="Updates" onSubmit={close}>
      <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Quire {current}</h2>
      <p role="status" className="mt-1 min-h-[1lh] text-[13px] text-ink-2">
        {status}{" "}
        {version && (
          <button type="button" onClick={openRelease} className="text-accent hover:opacity-80">
            What's new
          </button>
        )}
      </p>
      <Group className="mt-4">
        <Row className="justify-between">
          <span className="text-[13.5px] text-ink">Check automatically</span>
          <Switch label="Check for updates automatically" checked={auto} onChange={setAutoUpdate} />
        </Row>
      </Group>
      <div className="mt-5 flex items-center justify-end gap-2">
        {!version && (
          <button type="button" disabled={step === "checking"} onClick={() => void checkForUpdates()} className={`${button} mr-auto pl-0 text-ink-2 hover:text-ink disabled:opacity-40`}>
            Check now
          </button>
        )}
        <button autoFocus className={`${button} bg-surface-2 text-ink`}>
          Done
        </button>
        <UpdateButton className="h-8 rounded-full bg-accent px-4 text-[13px] text-accent-ink" />
      </div>
    </Sheet>
  );
}
