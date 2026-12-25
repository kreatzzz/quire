import { useEffect, useState } from "react";
import { checkForUpdates, openRelease, setAutoUpdate, type UpdateProblem, useUpdates } from "../updates";
import { Switch } from "./IconButton";
import { Group, Row } from "./Rows";
import { button, close, Sheet } from "./TabSheets";
import { UpdateButton } from "./UpdateButton";

const problems: Record<UpdateProblem["kind"], string> = {
  timeout: "GitHub took too long to answer.",
  certificate: "The secure connection to GitHub couldn't be verified. A VPN, antivirus or work network may be inspecting it.",
  connection: "Couldn't connect to GitHub. Check your internet connection, VPN or firewall.",
  other: "Couldn't read the list of updates.",
};

export default function UpdatesSheet() {
  const { auto, step, version, problem } = useUpdates();
  const failed = step === "unreachable" && problem;
  const [current, setCurrent] = useState("");
  useEffect(() => {
    void import("@tauri-apps/api/app").then(({ getVersion }) => getVersion()).then(setCurrent);
  }, []);

  const status = version
    ? `Quire ${version} is available.`
    : step === "checking"
      ? "Checking…"
      : failed
        ? problems[failed.kind]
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
        {failed && (
          <button type="button" onClick={openRelease} className="text-accent hover:opacity-80">
            Download from GitHub
          </button>
        )}
      </p>
      {failed && <p className="mt-2 text-[11.5px] break-words text-ink-3 select-text">{failed.detail}</p>}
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
