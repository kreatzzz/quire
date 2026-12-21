// Trust store, revocation and timestamp checks: bun scripts/trust-check.ts
// Needs the fixtures (cd fixtures && uv run make_fixtures.py).
//  - loads the bundled EU Trusted List and checks its shape;
//  - injects the test CA into a copy of it as a German qualified service, to
//    exercise EU path validation and the service status history (no real
//    EU-signed sample is used);
//  - checks embedded OCSP/CRL in the DSS and in the adbe attribute, a revoked
//    certificate, a signature timestamp and a document timestamp.
import { readFileSync } from "node:fs";
import * as pkijs from "pkijs";
import { keyId } from "../src/engine/pki";
import type { Eutl } from "../src/engine/trust";
import type { SignatureReport, VerifyOptions } from "../src/engine/types";
import { arrayBuffer, loadWorker } from "./harness";

const out = new URL("../fixtures/out/", import.meta.url).pathname;
const pemToB64 = (pem: string) => pem.replace(/-----[^-]+-----|\s+/g, "");
const caB64 = pemToB64(readFileSync(out + "ca.pem", "utf8"));
const ca = pkijs.Certificate.fromBER(Uint8Array.from(atob(caB64), (c) => c.charCodeAt(0)));

const real = JSON.parse(readFileSync(new URL("../public/trust/eutl.json", import.meta.url), "utf8")) as Eutl;
let failures = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures++;
};

check(real.counts.countries >= 25 && real.services.length > 1000 && real.keys.length > 1000, `EU list: ${real.counts.countries} lists, ${real.services.length} services, ${real.keys.length} keys (generated ${real.generatedAt})`);
check(real.services.every((s) => s.k.every((k) => typeof real.keys[k] === "string") && s.h.length > 0), "every service has keys and a status history");
check(new Set(real.keys).size === real.keys.length, "keys are deduplicated");

// The test CA as a qualified CA (and TSA) in Germany.
const caKey = await keyId(ca);
const list = () => {
  const l: Eutl = structuredClone(real);
  const k = l.keys.push(caKey) - 1;
  l.services.push({ c: "DE", tsp: "Quire Test TSP", name: "Quire Test QC CA", t: "QC", u: "s", h: [["granted", 0]], k: [k] });
  l.services.push({ c: "DE", tsp: "Quire Test TSP", name: "Quire Test QTST", t: "QTST", h: [["granted", 0]], k: [k] });
  return JSON.stringify(l);
};
const call = await loadWorker({ eutl: list });

async function verify(file: string, opts: VerifyOptions): Promise<SignatureReport[]> {
  await call("open", arrayBuffer(readFileSync(out + file)));
  return call("signatures", opts);
}

// 1. User trust: the CA imported as a trusted certificate.
{
  const [s] = await verify("ca-signed.pdf", { trusted: [caB64], eutl: false });
  check(s.integrity === "intact" && s.trust === "trusted" && s.trustSource === "You trusted this certificate", `user-trusted CA anchors the chain (${s.trust}, ${s.trustSource})`);
  check(s.chain.length === 2 && s.revocation?.status === "not-checked", `chain of 2; revocation not checked without data (${s.revocation?.status})`);
  const [u] = await verify("ca-signed.pdf", { trusted: [], eutl: false });
  check(u.trust === "unknown", "without the anchor the identity is unknown");
}

// 2. EU Trusted List (synthetic entry for the test CA).
{
  const [s] = await verify("ca-signed.pdf", { trusted: [], eutl: true });
  check(s.trust === "trusted" && s.trustSource === "EU Trusted List · Germany · Quire Test QC CA", `EU list anchors the chain (${s.trustSource})`);
  const [off] = await verify("ca-signed.pdf", { trusted: [], eutl: false });
  check(off.trust === "unknown", "turning the EU list off removes that trust");
}

// 3. Embedded revocation data.
{
  const [ltv] = await verify("ca-signed-ltv.pdf", { trusted: [caB64] });
  check(ltv.revocation?.status === "good" && ltv.revocation.source === "embedded", `DSS OCSP/CRL: not revoked (${JSON.stringify(ltv.revocation)})`);
  const [adbe] = await verify("ca-signed-adbe.pdf", { trusted: [caB64] });
  check(adbe.revocation?.status === "good" && adbe.revocation.source === "embedded", `adbe-revocationInfoArchival: not revoked (${JSON.stringify(adbe.revocation)})`);
  const [rev] = await verify("ca-revoked.pdf", { trusted: [caB64] });
  check(rev.revocation?.status === "revoked" && !!rev.revocation.revokedAt && rev.revocation.revokedAt < (rev.validatedAt ?? 0), `revoked before signing (${rev.revocation?.detail})`);
}

// 3b. Online checks degrade: the fixture's OCSP/CRL hosts don't exist.
{
  const [s] = await verify("ca-signed.pdf", { trusted: [caB64], online: true });
  check(s.revocation?.status === "unknown" && /Couldn't check online/.test(s.revocation.detail ?? ""), `unreachable responder → "${s.revocation?.detail}"`);
}

// 4. Timestamps.
{
  const sigs = await verify("doc-timestamp.pdf", { trusted: [caB64] });
  const [sig, doc] = sigs;
  check(!!sig.tsa?.verified && sig.tsa.trusted && sig.timestamp === sig.tsa.time, `signature timestamp verified and trusted (${sig.tsa?.tsa}, ${sig.tsa?.trustSource})`);
  check(sig.validatedAt === sig.timestamp, "the timestamp is the validation time");
  check(doc?.kind === "timestamp" && doc.integrity === "intact" && doc.trust === "trusted" && doc.signer === "Quire Test TSA", `document timestamp recognised (${doc?.kind}, ${doc?.integrity}, ${doc?.trust})`);
  const [eu] = await verify("ca-timestamped.pdf", { trusted: [], eutl: true });
  check(!!eu.tsa?.trusted && eu.tsa.trustSource === "EU Trusted List · Germany · Quire Test QTST", `TSA anchored by the EU list (${eu.tsa?.trustSource})`);
}

// 5. Status history: a service is trusted only for times when it was granted.
{
  const { indexEutl, makeStore } = await import("../src/engine/trust");
  const year = 365 * 86400_000;
  const now = Date.now();
  const l = JSON.parse(list()) as Eutl;
  l.services[l.services.length - 2].h = [["withdrawn", now - year], ["granted", now - 5 * year]];
  const store = await makeStore([], [], indexEutl(l));
  const before = await store.lookup(ca, "sign", false, now - 2 * year);
  const after = await store.lookup(ca, "sign", false, now);
  const ancient = await store.lookup(ca, "sign", false, now - 10 * year);
  check(!!before?.ok && !!before.note?.includes("withdrawn"), `signed while granted: trusted, with a note (${before?.note})`);
  check(after?.ok === false, "signed after withdrawal: not trusted");
  check(ancient?.ok === false, "signed before the service was granted: not trusted");
  check((await store.lookup(ca, "sign", true, now)) === null, "a CA key never anchors a signer certificate directly");
}

// 6. Government roots outside the EU list, against the real bundled list.
{
  const { indexEutl, makeStore } = await import("../src/engine/trust");
  const store = await makeStore([], [], indexEutl(real));
  const at = Date.parse("2026-06-01");
  const root = (f: string) => pkijs.Certificate.fromBER(new Uint8Array(readFileSync(new URL(`../fixtures/roots/${f}`, import.meta.url))));
  for (const [file, want] of [
    ["cca-india-2022.cer", "Root CA of India · CCA India 2022"],
    ["fcpca-g2.cer", "US Federal PKI · Federal Common Policy CA G2"],
    ["swiss-qc.cer", "Swiss Trusted List · "],
  ] as const) {
    const hit = await store.lookup(root(file), "sign", false, at);
    check(!!hit?.ok && hit.source.startsWith(want), `${file} anchors signatures (${hit?.source})`);
  }
}

console.log(failures ? `\n${failures} check(s) failed` : "\nall trust checks passed");
process.exit(failures ? 1 : 0);
