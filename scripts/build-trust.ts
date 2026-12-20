// Builds public/trust/eutl.json from the EU List of Trusted Lists (LOTL).
// Run: bun scripts/build-trust.ts
//
// Follows every member state's XML trusted list and keeps the certificates of
// qualified services that matter for signatures and timestamps (CA/QC,
// NationalRootCA-QC, TSA/QTST), with their status history, so a service that
// was withdrawn still anchors signatures made while it was granted.
//
// The XML signatures on the lists are not checked here (that needs XML-DSig
// canonicalisation); the lists are fetched over HTTPS from the addresses the
// LOTL publishes.

import * as asn1js from "asn1js";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const LOTL = "https://ec.europa.eu/tools/lotl/eu-lotl.xml";
const TYPES: Record<string, "QC" | "ROOT" | "QTST"> = {
  "http://uri.etsi.org/TrstSvc/Svctype/CA/QC": "QC",
  "http://uri.etsi.org/TrstSvc/Svctype/NationalRootCA-QC": "ROOT",
  "http://uri.etsi.org/TrstSvc/Svctype/TSA/QTST": "QTST",
};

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

async function get(url: string, tries = 3): Promise<string> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    return await res.text();
  } catch (e) {
    if (tries <= 1) throw e;
    await Bun.sleep(2000);
    return get(url, tries - 1);
  }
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

const keys: string[] = [];
const keyIndex = new Map<string, number>();
const services: Service[] = [];
const countries: Record<string, { issued: string; services: number }> = {};
const failed: string[] = [];

let certCount = 0;
function addCert(b64: string): number {
  certCount++;
  const id = keyId(Buffer.from(b64.replace(/\s+/g, ""), "base64"));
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
        const t = TYPES[first(info, "ServiceTypeIdentifier") ?? ""];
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

services.sort((a, b) => a.c.localeCompare(b.c) || a.name.localeCompare(b.name));
const out = {
  v: 1,
  source: LOTL,
  generatedAt: new Date().toISOString(),
  lotlIssued: first(lotl, "ListIssueDateTime") ?? "",
  counts: { countries: Object.keys(countries).length, services: services.length, certificates: certCount, keys: keys.length },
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
