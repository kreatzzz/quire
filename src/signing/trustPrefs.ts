// What the verifier trusts on this device. Small on purpose: actions.ts imports
// it, so it is part of the first load. The trust list itself loads in the worker.

import type { VerifyOptions } from "../engine/types";
import { listIds } from "./idStore";
import { installRelay } from "./relay";

const TRUSTED = "quire:trusted"; // the existing per-device list of trusted certificates
const PREFS = "quire:trust-prefs";

export interface TrustPrefs {
  eutl: boolean; // use the bundled government trust lists
  online: boolean; // check revocation online when nothing is embedded
}

const read = <T>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
};

export const trustPrefs = (): TrustPrefs => ({ eutl: true, online: false, ...read<Partial<TrustPrefs>>(PREFS, {}) });
export const setTrustPrefs = (p: Partial<TrustPrefs>) => localStorage.setItem(PREFS, JSON.stringify({ ...trustPrefs(), ...p }));

export const trustedList = (): string[] => read<string[]>(TRUSTED, []);
export const setTrustedList = (list: string[]) => localStorage.setItem(TRUSTED, JSON.stringify([...new Set(list)]));

export async function verifyOptions(): Promise<VerifyOptions> {
  const p = trustPrefs();
  return { trusted: trustedList(), ids: (await listIds()).map((i) => i.chain[0]), eutl: p.eutl, online: p.online, relay: installRelay() };
}
