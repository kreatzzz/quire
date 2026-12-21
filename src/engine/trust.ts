// Trust anchors and certification path validation.
//
// Anchors come from three places: the user's own digital IDs, certificates the
// user chose to trust, and the bundled government lists (public/trust/eutl.json:
// the EU and Swiss trusted lists plus the roots of India and the US federal PKI,
// built by scripts/build-trust.ts and fetched only when a signature is verified).
// Paths are validated at one moment (the timestamp, else the claimed signing
// time): every certificate must be valid then, issuers must be CAs, and the
// signer's key usage must allow signing.

import * as pkijs from "pkijs";
import { netFetch } from "./net";
import { aiaUrls, buildChain, extKeyUsage, fromBase64, isCA, isSelfIssued, keyId, keyUsage, OID, parseCert, certsFromFile, signedBy } from "./pki";
import type { Trust } from "./types";

export interface EutlService {
  c: string;
  tsp: string;
  name: string;
  t: "QC" | "ROOT" | "QTST";
  u?: string;
  h: [string, number][];
  k: number[];
}

export interface Eutl {
  v: number;
  generatedAt: string;
  lotlIssued: string;
  counts: { countries: number; services: number; certificates: number; keys: number };
  services: EutlService[];
  keys: string[];
}

const COUNTRIES: Record<string, string> = {
  AT: "Austria", BE: "Belgium", BG: "Bulgaria", CY: "Cyprus", CZ: "Czechia", DE: "Germany", DK: "Denmark", EE: "Estonia",
  EL: "Greece", ES: "Spain", FI: "Finland", FR: "France", HR: "Croatia", HU: "Hungary", IE: "Ireland", IS: "Iceland",
  IT: "Italy", LI: "Liechtenstein", LT: "Lithuania", LU: "Luxembourg", LV: "Latvia", MT: "Malta", NL: "Netherlands",
  NO: "Norway", PL: "Poland", PT: "Portugal", RO: "Romania", SE: "Sweden", SI: "Slovenia", SK: "Slovakia",
};

// Where an entry comes from, in the words the signature panel shows.
function listName(s: EutlService): string {
  if (s.c === "CH") return `Swiss Trusted List · ${s.name || s.tsp}`;
  if (s.c === "IN") return `Root CA of India · ${s.name}`;
  if (s.c === "US") return `US Federal PKI · ${s.name}`;
  return `EU Trusted List · ${COUNTRIES[s.c] ?? s.c} · ${s.name || s.tsp}`;
}

// Statuses under which a service counted as qualified / supervised.
const GOOD = new Set(["granted", "recognisedatnationallevel", "undersupervision", "accredited", "supervisionincessation"]);

export interface EutlIndex {
  list: Eutl;
  byKey: Map<string, EutlService[]>;
}

export function indexEutl(list: Eutl): EutlIndex {
  const byKey = new Map<string, EutlService[]>();
  for (const s of list.services) for (const k of s.k) byKey.set(list.keys[k], [...(byKey.get(list.keys[k]) ?? []), s]);
  return { list, byKey };
}

let eutlPromise: Promise<EutlIndex | null> | null = null;

// Loaded once per worker, and only when a signature is checked with the list on.
export function loadEutl(): Promise<EutlIndex | null> {
  eutlPromise ??= (async () => {
    try {
      const base = (import.meta.env?.BASE_URL as string | undefined) ?? "/";
      const res = await fetch(new URL(`${base}trust/eutl.json`, self.location.href));
      if (!res.ok) return null;
      return indexEutl((await res.json()) as Eutl);
    } catch {
      eutlPromise = null; // try again next time
      return null;
    }
  })();
  return eutlPromise;
}

export type Purpose = "sign" | "tsa";

export interface AnchorHit {
  source: string;
  ok: boolean; // trusted at the validation time
  note?: string;
}

export interface TrustStore {
  lookup(cert: pkijs.Certificate, purpose: Purpose, isLeaf: boolean, at: number): Promise<AnchorHit | null>;
}

const dayFmt = (t: number) => new Date(t).toISOString().slice(0, 10);

function serviceAt(s: EutlService, at: number): boolean {
  const entry = s.h.find(([, since]) => since <= at);
  return !!entry && GOOD.has(entry[0]);
}

// `eutl`: use the bundled list (true), none (false), or a given index (tests).
export async function makeStore(user: string[], ids: string[], eutl: boolean | EutlIndex): Promise<TrustStore> {
  const userKeys = new Map<string, string>();
  for (const [list, label] of [
    [user, "You trusted this certificate"],
    [ids, "Your digital ID on this device"],
  ] as const) {
    for (const b64 of list) {
      const c = parseCert(fromBase64(b64));
      if (c) userKeys.set(await keyId(c), label);
    }
  }
  const tl = eutl === true ? await loadEutl() : eutl || null;

  return {
    async lookup(cert, purpose, isLeaf, at) {
      const id = await keyId(cert);
      const mine = userKeys.get(id);
      if (mine) return { source: mine, ok: true };
      // Timestamps prefer QTST entries; signatures never use them.
      const services = tl?.byKey
        .get(id)
        ?.filter((s) => (purpose === "tsa" || s.t !== "QTST") && (!isLeaf || s.t === "QTST"))
        .sort((a, b) => +(b.t === "QTST") - +(a.t === "QTST"));
      if (!services?.length) return null;
      const good = services.find((s) => serviceAt(s, at));
      const s = good ?? services[0];
      const source = listName(s);
      if (!good) return { source, ok: false, note: "The trusted list shows this service wasn't qualified at that time." };
      const [now, since] = s.h[0];
      return GOOD.has(now) ? { source, ok: true } : { source, ok: true, note: `The service has been ${now} since ${dayFmt(since)}; it was qualified at that time.` };
    },
  };
}

// Uses that count as signing documents. Many CAs issue signing certificates
// with emailProtection or clientAuth, so accept those too, like Acrobat does.
const SIGNING_EKUS = new Set([
  "1.3.6.1.5.5.7.3.36", // documentSigning
  "1.3.6.1.5.5.7.3.4", // emailProtection
  "1.3.6.1.5.5.7.3.2", // clientAuth
  "1.2.840.113583.1.1.5", // Adobe authentic documents trust
  "1.3.6.1.4.1.311.10.3.12", // Microsoft document signing
  "2.5.29.37.0", // any
]);

function usageProblem(leaf: pkijs.Certificate, purpose: Purpose): string | undefined {
  const ku = keyUsage(leaf);
  const eku = extKeyUsage(leaf);
  if (purpose === "tsa") {
    if (eku && !eku.includes(OID.ekuTimestamping)) return "The timestamp certificate isn't meant for timestamping.";
    return undefined;
  }
  if (ku !== null && !(ku & 0b11)) return "This certificate isn't allowed to sign documents.";
  if (eku && !eku.some((e) => SIGNING_EKUS.has(e))) return "This certificate is meant for other purposes, not signing documents.";
  return undefined;
}

export interface PathResult {
  trust: Trust;
  source?: string;
  note?: string;
  problem?: string;
  chain: pkijs.Certificate[];
}

// Fetch a missing issuer from the certificate's "CA issuers" address.
async function fetchIssuer(cert: pkijs.Certificate): Promise<pkijs.Certificate | null> {
  for (const url of aiaUrls(cert, OID.caIssuers)) {
    try {
      for (const c of certsFromFile(await netFetch(url))) if (c.subject.isEqual(cert.issuer) && (await signedBy(cert, c))) return c;
    } catch {
      /* try the next address */
    }
  }
  return null;
}

export async function validatePath(
  leaf: pkijs.Certificate,
  pool: pkijs.Certificate[],
  store: TrustStore,
  at: number,
  purpose: Purpose,
  online: boolean,
): Promise<PathResult> {
  const chain = await buildChain(leaf, pool);
  // Complete the chain online when the signature didn't embed it.
  for (let i = 0; online && i < 3 && !isSelfIssued(chain[chain.length - 1]); i++) {
    const issuer = await fetchIssuer(chain[chain.length - 1]);
    if (!issuer) break;
    chain.push(issuer);
  }

  for (let i = 0; i < chain.length; i++) {
    const hit = await store.lookup(chain[i], purpose, i === 0, at);
    if (!hit) continue;
    const path = chain.slice(0, i + 1);
    // Every certificate below the anchor must be valid at `at`, and every issuer below it a CA.
    for (let j = 1; j < i; j++) {
      const c = chain[j];
      if (at < c.notBefore.value.getTime() || at > c.notAfter.value.getTime())
        return { trust: "untrusted", chain: path, source: hit.source, problem: "An issuing certificate wasn't valid at the time of signing." };
      if (!isCA(c)) return { trust: "untrusted", chain: path, source: hit.source, problem: "A certificate in the chain isn't allowed to issue certificates." };
    }
    const problem = usageProblem(leaf, purpose);
    if (problem) return { trust: "untrusted", chain: path, source: hit.source, problem };
    return hit.ok ? { trust: "trusted", chain: path, source: hit.source, note: hit.note } : { trust: "untrusted", chain: path, source: hit.source, problem: hit.note };
  }
  return { trust: "unknown", chain };
}
