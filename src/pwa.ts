// Install state for "Make Quire your PDF app", and service worker registration.
// Imported once from main.tsx so `beforeinstallprompt` is caught early.
import { useSyncExternalStore } from "react";
import { isNative } from "./native";
import { get, subscribe } from "./store";

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export { isNative };

let prompt: InstallPrompt | null = null;
let installed = matchMedia("(display-mode: standalone)").matches;
let open = false;
let snapshot = { open, installed, canInstall: false };
const listeners = new Set<() => void>();

function emit() {
  snapshot = { open, installed, canInstall: !!prompt };
  for (const l of listeners) l();
}

addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault(); // keep it for our Install button instead of the mini-infobar
  prompt = e as InstallPrompt;
  emit();
});
addEventListener("appinstalled", () => {
  prompt = null;
  installed = true;
  emit();
});

if (import.meta.env.PROD && !isNative && "serviceWorker" in navigator) {
  addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").then(watchUpdates, () => {}));
}

// A new version installs in the background and waits. Switching mid-document would drop
// open tabs, so it's applied only on the home screen, and not in the first seconds after
// launch, when the OS may still be handing over a file to open.
function watchUpdates(reg: ServiceWorkerRegistration) {
  const sw = navigator.serviceWorker;
  if (!sw.controller) return; // first install: nothing to replace
  let ready = false;
  const apply = () => {
    if (ready && reg.waiting && get().tabs.length === 0 && get().status === "empty") reg.waiting.postMessage("skip-waiting");
  };
  sw.addEventListener("controllerchange", () => location.reload(), { once: true });
  reg.addEventListener("updatefound", () => reg.installing?.addEventListener("statechange", apply));
  subscribe(apply);
  setTimeout(() => ((ready = true), apply()), 3000);
}

export const openAppSheet = (v = true) => {
  open = v;
  emit();
};

export function usePwa() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => snapshot,
  );
}

export async function install() {
  if (!prompt) return;
  await prompt.prompt();
  const { outcome } = await prompt.userChoice;
  prompt = null;
  if (outcome === "accepted") installed = true;
  emit();
}
