import { useEffect, useState } from "react";
import { install, isNative, openAppSheet, usePwa } from "../pwa";
import { Segmented } from "./IconButton";

type OS = "windows" | "macos" | "chromeos" | "linux";

const OSES: { id: OS; label: string }[] = [
  { id: "windows", label: "Windows" },
  { id: "macos", label: "macOS" },
  { id: "chromeos", label: "ChromeOS" },
  { id: "linux", label: "Linux" },
];

const STEPS: Record<OS, string[]> = {
  windows: ["Open Settings › Apps › Default apps.", "Under Set a default for a file type, search for .pdf.", "Select the current app, choose Quire, then Set default."],
  macos: ["In Finder, select any PDF and press ⌘I.", "Under Open with, choose Quire.", "Click Change All… and confirm."],
  chromeos: ["In Files, right-click a PDF.", "Choose Open with › Change default.", "Pick Quire."],
  linux: [
    "Right-click a PDF in Files and choose Open With… (on KDE: Properties › File Type Options).",
    "Select Quire.",
    "Turn on Always use for this file type, or move Quire to the top.",
  ],
};

function detectOS(): OS {
  const ua = navigator.userAgent;
  if (/CrOS/.test(ua)) return "chromeos";
  if (/Mac/.test(ua)) return "macos";
  if (/Win/.test(ua)) return "windows";
  return "linux";
}

// Installed web apps can only claim file types in Chromium browsers (Chrome, Edge…).
const fileHandling = "launchQueue" in window;
const mobile = /Android|iPhone|iPad/.test(navigator.userAgent);

function InstallStatus() {
  const { installed, canInstall } = usePwa();
  if (installed) return <p className="text-[13px] text-ink-2">Quire is installed.</p>;
  if (canInstall)
    return (
      <div className="flex items-center gap-3">
        <button
          onClick={() => void install()}
          className="h-8 shrink-0 rounded-full bg-accent px-4 text-[13px] font-medium text-accent-ink transition-transform active:scale-[0.97]"
        >
          Install Quire
        </button>
        <p className="text-[12px] leading-snug text-ink-2">Opens in its own window and works offline.</p>
      </div>
    );
  if (mobile) return <p className="text-[13px] leading-snug text-ink-2">Setting a default PDF app from the web works on computers only. On this device, open PDFs in Quire from the browser.</p>;
  if (fileHandling) return <p className="text-[13px] leading-snug text-ink-2">Choose Install Quire in the address bar or in the browser menu.</p>;
  return (
    <p className="text-[13px] leading-snug text-ink-2">
      Opening PDFs straight from your computer works only in Chrome and Edge, which let an installed web app handle PDF files. In this browser, open or drop files here instead.
    </p>
  );
}

export default function DefaultAppSheet() {
  const [os, setOs] = useState(detectOS);
  const close = () => openAppSheet(false);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, []);

  const showSteps = isNative || (fileHandling && !mobile);

  return (
    <div className="scrim fixed inset-0 z-50 grid place-items-center bg-black/20" onPointerDown={close}>
      <div
        role="dialog"
        aria-label="Make Quire your PDF app"
        className="glass animate-rise w-[440px] max-w-[calc(100vw-32px)] rounded-[22px] p-5"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Make Quire your PDF app</h2>
        <p className="mt-1 text-[12.5px] leading-snug text-ink-2">
          {isNative ? "Quire is installed on this computer. Make it the default once and PDFs open here." : "Install Quire from your browser, then make it the default for PDF files."}
        </p>

        {!isNative && (
          <section className="mt-5">
            <h3 className="mb-2 text-[11px] font-medium text-ink-3">Install</h3>
            <InstallStatus />
          </section>
        )}

        {showSteps && (
          <section className="mt-5">
            <h3 className="mb-2 text-[11px] font-medium text-ink-3">Set as default</h3>
            <Segmented label="Operating system" value={os} options={OSES} onChange={setOs} />
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[13px] leading-snug text-ink marker:text-ink-3">
              {STEPS[os].map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            {!isNative && <p className="mt-3 text-[12px] leading-snug text-ink-3">The first time a PDF opens this way, the browser asks whether Quire may open it. Choose Allow.</p>}
          </section>
        )}

        <div className="mt-5 flex justify-end">
          <button onClick={close} className="rounded-[9px] bg-surface-2 px-3.5 py-1.5 text-[13px] font-medium text-ink hover:bg-surface-3">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
