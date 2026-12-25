// Updates for the desktop app, from the latest GitHub release. Nothing is downloaded until
// the user asks, and the Tauri plugin rejects a file that isn't signed with Quire's key.
// The web app updates through its service worker instead (pwa.ts).
import type { Update } from "@tauri-apps/plugin-updater";
import { useSyncExternalStore } from "react";
import { isNative } from "./native";
import { get, set as setApp, tabState, toast } from "./store";

const AUTO_KEY = "quire:auto-update";
const RELEASES = "https://github.com/kreatzzz/quire/releases";
const DAY = 24 * 60 * 60 * 1000;

interface Updates {
  auto: boolean;
  // manual: this install can't replace itself (.deb, .rpm, or a folder we can't write to).
  step: "idle" | "checking" | "current" | "unreachable" | "available" | "downloading" | "ready" | "installing" | "manual";
  version: string | null;
  percent: number;
  problem: UpdateProblem | null; // why the last check failed
}

// What updates.rs answers: a new version, or why the check failed.
type Found = ConstructorParameters<typeof Update>[0];
export interface UpdateProblem {
  kind: "timeout" | "certificate" | "connection" | "other";
  detail: string;
}

let state: Updates = { auto: localStorage.getItem(AUTO_KEY) !== "off", step: "idle", version: null, percent: 0, problem: null };
let update: Update | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<Updates>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export const useUpdates = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => state,
  );

export const openUpdates = () => {
  setApp({ sheet: { kind: "updates" } });
  if (!state.version) void checkForUpdates();
};

export const openRelease = () => window.open(state.version ? `${RELEASES}/tag/v${state.version}` : RELEASES);

export function setAutoUpdate(auto: boolean) {
  localStorage.setItem(AUTO_KEY, auto ? "on" : "off");
  set({ auto });
}

export async function checkForUpdates() {
  if (state.version || state.step === "checking") return;
  set({ step: "checking" });
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const found = await invoke<Found | null>("check_for_update");
    if (!found) return set({ step: "current" });
    const [{ Update }, { getBundleType }] = await Promise.all([import("@tauri-apps/plugin-updater"), import("@tauri-apps/api/app")]);
    update = new Update(found);
    const type = await getBundleType();
    set({ version: update.version, step: type === "deb" || type === "rpm" ? "manual" : "available" });
  } catch (e) {
    console.warn("Update check failed", e);
    set({ step: "unreachable", problem: typeof e === "object" && e && "kind" in e ? (e as UpdateProblem) : { kind: "other", detail: String(e) } });
  }
}

// The update button: download, then restart into the new version.
export async function advanceUpdate() {
  if (state.step === "manual") return void openRelease();
  try {
    if (state.step === "available") await download();
    else if (state.step === "ready") await restart();
  } catch (e) {
    console.warn("Update failed", e);
    set({ step: "manual" });
    toast("Couldn't update. Download it instead.", "warn");
  }
}

async function download() {
  set({ step: "downloading", percent: 0 });
  let total = 0;
  let got = 0;
  await update!.download((e) => {
    if (e.event === "Started") total = e.data.contentLength ?? 0;
    if (e.event !== "Progress" || !total) return;
    got += e.data.chunkLength;
    const percent = Math.min(100, Math.floor((got / total) * 100));
    if (percent !== state.percent) set({ percent });
  });
  set({ step: "ready" });
}

async function restart() {
  if (get().tabs.some((t) => tabState(t.id)?.history.dirty)) return toast("Save or close your edited documents first", "warn");
  set({ step: "installing" });
  await update!.install(); // on Windows the installer closes and reopens Quire itself
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("restart");
}

// The button's words, or null when there is nothing to offer.
export function updateLabel({ step, percent }: Updates): string | null {
  switch (step) {
    case "available":
      return "Update";
    case "downloading":
      return `Downloading ${percent}%`;
    case "ready":
      return "Restart to update";
    case "installing":
      return "Updating…";
    case "manual":
      return "Download update";
    default:
      return null;
  }
}

if (isNative) {
  const auto = () => void (state.auto && checkForUpdates());
  setTimeout(auto, 5000); // after the first document is up
  setInterval(auto, DAY);
}
