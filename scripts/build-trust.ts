// Builds public/trust/eutl.json from the EU List of Trusted Lists (LOTL), the
// Swiss trusted list (same ETSI format), and a few government roots outside it.
// Run: bun scripts/build-trust.ts
//
// Follows every member state's XML trusted list and keeps the certificates of
// qualified services that matter for signatures and timestamps (CA/QC,
// NationalRootCA-QC, TSA/QTST), with their status history, so a service that
// was withdrawn still anchors signatures made while it was granted.
//
// The government roots are pinned by SHA-256 fingerprint: a changed download
// fails the build instead of quietly trusting a different key.
//
// The XML signatures on the lists are not checked here (that needs XML-DSig
// canonicalisation); the lists are fetched over HTTPS from the addresses the
// LOTL publishes.

import * as asn1js from "asn1js";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const LOTL = "https://ec.europa.eu/tools/lotl/eu-lotl.xml";
const SWISS = "https://trustedlist.tsl-switzerland.ch/tsl-ch.xml";
const CCA = "https://cca.gov.in/cca/sites/default/files/files/";
// Roots of national PKIs that publish no ETSI trusted list. Expired ones stay,
// so signatures made while they were valid still verify.
const ROOTS = [
  { c: "IN", tsp: "Controller of Certifying Authorities", url: `${CCA}CCAIndia2022.cer`, sha256: "9a3fd3176798e842ddcb12c262f11cfacca70a8b84c6ea6fda30842a95a94cd8" },
  { c: "IN", tsp: "Controller of Certifying Authorities", url: `${CCA}CCAIndia2022SPL.cer`, sha256: "b724689b79b2ef9421ef8f5cc733eb093851b170ee715177005a09f226d8c91a" },
  { c: "IN", tsp: "Controller of Certifying Authorities", url: `${CCA}CCAIndia2015.cer`, sha256: "c34c5df53080078ffe45b21a7f600469917204f4f0293f1d7209393e5265c04f" },
  { c: "IN", tsp: "Controller of Certifying Authorities", url: `${CCA}CCAIndia2014.cer`, sha256: "60109bc6c38328598a112c7a25e38b0f23e5a7511cb815fb64e0c4ff05db7df7" },
  { c: "IN", tsp: "Controller of Certifying Authorities", url: `${CCA}cca%20india%202011.cer`, sha256: "2d66a702ae81ba03af8cff55ab318afa919039d9f31b4d64388680f81311b65a" },
  { c: "US", tsp: "US Federal PKI", url: "http://repo.fpki.gov/fcpca/fcpcag2.crt", sha256: "5f9aecc24616b2191372600dd80f6dd320c8ca5a0ceb7f09c985ebf0696934fc" },
];

// Keyed by the part after ".../Svctype/": Switzerland publishes the same types under its own domain.
const TYPES: Record<string, "QC" | "ROOT" | "QTST"> = { "CA/QC": "QC", "NationalRootCA-QC": "ROOT", "TSA/QTST": "QTST" };
const serviceType = (uri: string) => TYPES[uri.trim().split("/Svctype/")[1] ?? ""];

// Namespace prefixes differ between countries, so match any prefix.
const blocks = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`, "g"))].map((m) => m[1]);
const first = (xml: string, tag: string) => blocks(xml, tag)[0]?.trim();
const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));

function englishName(xml: string): string {
  const names = [...xml.matchAll(/<(?:[\w-]+:)?Name\b[^>]*xml:lang="([^"]+)"[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?Name>/g)];
  const en = names.find((n) => n[1].toLowerCase().startsWith("en")) ?? names[0];
  return en ? decode(en[2].trim()) : "";
}

async function fetchOk(url: string, tries = 3): Promise<Response> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    return res;
  } catch (e) {
    if (tries <= 1) throw e;
    await Bun.sleep(2000);
    return fetchOk(url, tries - 1);
  }
}
const get = async (url: string) => (await fetchOk(url)).text();

// Certificate files come as DER, PEM, or bare base64.
function toDer(b: Uint8Array): Uint8Array {
  if (b[0] === 0x30) return b;
  return Buffer.from(new TextDecoder().decode(b).replace(/-----[^-]+-----|\s+/g, ""), "base64");
}

// A trusted list names a service by its public key, so that is what we keep:
// the first 128 bits of SHA-256 over the certificate's SubjectPublicKeyInfo.
// Quire matches it against the certificates embedded in a signature (or its
// DSS), which carry the full key. Full certificates would be 20 times larger.
function keyId(der: Uint8Array): string {
  const tbs = (asn1js.fromBER(der.slice().buffer).result as asn1js.Sequence).valueBlock.value[0] as asn1js.Sequence;
  const f = tbs.valueBlock.value;
  const o = f[0].idBlock.tagClass === 3 ? 1 : 0; // explicit [0] version
  return createHash("sha256").update(f[5 + o].valueBeforeDecodeView).digest().subarray(0, 16).toString("base64");
}

// The subject's common name, for display.
function subjectCN(der: Uint8Array): string {
  const tbs = (asn1js.fromBER(der.slice().buffer).result as asn1js.Sequence).valueBlock.value[0] as asn1js.Sequence;
  const f = tbs.valueBlock.value;
  const subject = f[4 + (f[0].idBlock.tagClass === 3 ? 1 : 0)] as asn1js.Sequence;
  for (const rdn of subject.valueBlock.value as asn1js.Set[])
    for (const atv of rdn.valueBlock.value as asn1js.Sequence[]) {
      const [oid, value] = atv.valueBlock.value;
      if ((oid as asn1js.ObjectIdentifier).valueBlock.toString() === "2.5.4.3") return (value as asn1js.Utf8String).valueBlock.value;
    }
  return "";
}

const STATUS = (uri: string) => uri.trim().split("/").pop()!;
const time = (s: string | undefined) => (s ? Date.parse(s.trim()) : 0);

interface Service {
  c: string; // country
  tsp: string; // provider
  name: string;
  t: "QC" | "ROOT" | "QTST";
  u?: string; // qualified uses for CA/QC: s = signatures, e = seals; absent = not stated
  h: [string, number][]; // status history, newest first: [status, since]
  k: number[]; // key indexes
}

const lotl = await get(LOTL);
const pointers = blocks(lotl, "OtherTSLPointer")
  .map((p) => ({
    url: first(p, "TSLLocation") ?? "",
    country: first(p, "SchemeTerritory") ?? "",
    mime: first(p, "MimeType") ?? "",
  }))
  .filter((p) => /xml/i.test(p.mime) && p.country && p.country !== "EU" && p.url !== LOTL && !/UKsigned/.test(p.url));
pointers.push({ url: SWISS, country: "CH", mime: "application/vnd.etsi.tsl+xml" });

const keys: string[] = [];
const keyIndex = new Map<string, number>();
const services: Service[] = [];
const countries: Record<string, { issued: string; services: number }> = {};
const failed: string[] = [];

let certCount = 0;
function addCert(b64: string | Uint8Array): number {
  certCount++;
  const id = keyId(typeof b64 === "string" ? Buffer.from(b64.replace(/\s+/g, ""), "base64") : b64);
  let i = keyIndex.get(id);
  if (i === undefined) {
    i = keys.push(id) - 1;
    keyIndex.set(id, i);
  }
  return i;
}

await Promise.all(
  pointers.map(async (p) => {
    let xml: string;
    try {
      xml = await get(p.url);
    } catch (e) {
      failed.push(`${p.country}: ${(e as Error).message}`);
      return;
    }
    let n = 0;
    for (const tsp of blocks(xml, "TrustServiceProvider")) {
      const tspName = englishName(first(tsp, "TSPName") ?? "");
      for (const svc of blocks(tsp, "TSPService")) {
        const info = first(svc, "ServiceInformation") ?? "";
        const t = serviceType(first(info, "ServiceTypeIdentifier") ?? "");
        if (!t) continue;
        const uris = blocks(info, "AdditionalServiceInformation").map((a) => first(a, "URI") ?? "");
        let u: string | undefined;
        if (t === "QC" && uris.length) {
          u = (uris.some((x) => x.endsWith("ForeSignatures")) ? "s" : "") + (uris.some((x) => x.endsWith("ForeSeals")) ? "e" : "");
          if (!u) continue; // website authentication only
        }
        const h: [string, number][] = [[STATUS(first(info, "ServiceStatus") ?? ""), time(first(info, "StatusStartingTime"))]];
        for (const inst of blocks(svc, "ServiceHistoryInstance")) h.push([STATUS(first(inst, "ServiceStatus") ?? ""), time(first(inst, "StatusStartingTime"))]);
        h.sort((a, b) => b[1] - a[1]);
        const k = [...new Set(blocks(first(info, "ServiceDigitalIdentity") ?? "", "X509Certificate").map(addCert))];
        if (!k.length) continue;
        services.push({ c: p.country, tsp: tspName, name: englishName(first(info, "ServiceName") ?? ""), t, ...(u ? { u } : {}), h, k });
        n++;
      }
    }
    countries[p.country] = { issued: first(xml, "ListIssueDateTime") ?? "", services: n };
  }),
);

for (const r of ROOTS) {
  try {
    const der = toDer(new Uint8Array(await (await fetchOk(r.url)).arrayBuffer()));
    const hash = createHash("sha256").update(der).digest("hex");
    if (hash !== r.sha256) throw new Error(`fingerprint changed (${hash})`);
    const cn = subjectCN(der);
    services.push({ c: r.c, tsp: r.tsp, name: cn, t: "ROOT", h: [["granted", 0]], k: [addCert(der)] });
    countries[r.c] = { issued: "", services: (countries[r.c]?.services ?? 0) + 1 };
  } catch (e) {
    failed.push(`${r.c} ${r.url}: ${(e as Error).message}`);
  }
}

const OUTSIDE_EU = new Set(["CH", ...ROOTS.map((r) => r.c)]);
services.sort((a, b) => a.c.localeCompare(b.c) || a.name.localeCompare(b.name));
const out = {
  v: 1,
  source: LOTL,
  generatedAt: new Date().toISOString(),
  lotlIssued: first(lotl, "ListIssueDateTime") ?? "",
  counts: { countries: Object.keys(countries).filter((c) => !OUTSIDE_EU.has(c)).length, services: services.length, certificates: certCount, keys: keys.length },
  countries,
  failed,
  services,
  keys,
};
mkdirSync("public/trust", { recursive: true });
const json = JSON.stringify(out);
writeFileSync("public/trust/eutl.json", json);
// A few bytes the trust settings can show without loading the whole list.
writeFileSync("public/trust/eutl.meta.json", JSON.stringify({ generatedAt: out.generatedAt, lotlIssued: out.lotlIssued, counts: out.counts }));
const gz = Bun.gzipSync(new TextEncoder().encode(json)).length;
console.log(`${out.counts.countries} lists, ${services.length} services, ${certCount} certificates, ${keys.length} keys; ${(json.length / 1024).toFixed(0)} KB raw, ${(gz / 1024).toFixed(0)} KB gzip`);
if (failed.length) console.log("failed:", failed.join("; "));
