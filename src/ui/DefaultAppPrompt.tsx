import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { toast } from "../store";
import { detectOS, STEPS } from "./DefaultAppSheet";
import { button, close, Sheet } from "./TabSheets";

const os = detectOS();

// The desktop app's "Make Quire your PDF app". macOS and Linux switch right away; Windows
// lets only the user do it, so there the button opens Quire's page in Settings.
export default function DefaultAppPrompt() {
  const [step, setStep] = useState<"ask" | "settings" | "failed" | "done">("ask");

  useEffect(() => {
    void invoke<boolean>("is_default_app").then((yes) => yes && setStep("done"));
  }, []);

  // Back from Settings, or from a system confirmation.
  useEffect(() => {
    if (step !== "settings" && step !== "failed") return;
    const check = () => void invoke<boolean>("is_default_app").then((yes) => yes && finish());
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [step]);

  const makeDefault = async () => {
    try {
      await invoke("make_default_app");
      if (await invoke<boolean>("is_default_app")) finish();
      else setStep(os === "windows" ? "settings" : "failed");
    } catch (e) {
      console.warn("Couldn't become the default app", e);
      setStep("failed");
    }
  };

  const done = step === "done";
  const message = {
    ask: os === "windows" ? "Windows asks you to confirm this in Settings." : "PDF files will open in Quire. You can change this at any time.",
    settings: "In the Settings window, set .pdf to Quire.",
    failed: "Quire couldn't change this itself. To do it by hand:",
    done: "PDF files open in Quire.",
  }[step];

  return (
    <Sheet label="Default PDF app" onSubmit={() => (done ? close() : void makeDefault())}>
      <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">{done ? "Quire is your PDF app" : "Make Quire your PDF app?"}</h2>
      <p role="status" className="mt-1 text-[13px] text-ink-2">
        {message}
      </p>
      {step === "failed" && (
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[13px] leading-snug text-ink marker:text-ink-3">
          {STEPS[os].map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      )}
      <div className="mt-5 flex justify-end gap-2">
        {!done && (
          <button type="button" onClick={close} className={`${button} bg-surface-2 text-ink`}>
            {step === "ask" ? "Not Now" : "Close"}
          </button>
        )}
        <button autoFocus className={`${button} bg-accent text-accent-ink`}>
          {done ? "Done" : step === "ask" ? (os === "windows" ? "Open Settings" : "Make Default") : step === "settings" ? "Open Again" : "Try Again"}
        </button>
      </div>
    </Sheet>
  );
}

function finish() {
  close();
  toast("PDF files now open in Quire", "ok");
}
