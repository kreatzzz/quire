// Small X.509 helpers shared by the verifier, trust store, revocation and signing.
// Only imported from lazily loaded modules, so PKI.js stays out of the first load.

import * as asn1js from "asn1js";
import * as pkijs from "pkijs";
import type { CertSummary } from "./types";

export const OID = {
  cn: "2.5.4.3",
  o: "2.5.4.10",
  c: "2.5.4.6",
  email: "1.2.840.113549.1.9.1",
  data: "1.2.840.113549.1.7.1",
  signedData: "1.2.840.113549.1.7.2",
  contentType: "1.2.840.113549.1.9.3",
  messageDigest: "1.2.840.113549.1.9.4",
  signingTime: "1.2.840.113549.1.9.5",
  timestampToken: "1.2.840.113549.1.9.16.2.14",
  signingCertV2: "1.2.840.113549.1.9.16.2.47",
  tstInfo: "1.2.840.113549.1.9.16.1.4",
  adbeRevocation: "1.2.840.113583.1.1.8",
  sha256: "2.16.840.1.101.3.4.2.1",
  keyUsage: "2.5.29.15",
  basicConstraints: "2.5.29.19",
  extKeyUsage: "2.5.29.37",
  crlDP: "2.5.29.31",
  aia: "1.3.6.1.5.5.7.1.1",
  ocspMethod: "1.3.6.1.5.5.7.48.1",
  caIssuers: "1.3.6.1.5.5.7.48.2",
  ekuTimestamping: "1.3.6.1.5.5.7.3.8",
  ekuOcspSigning: "1.3.6.1.5.5.7.3.9",
  ocspNoCheck: "1.3.6.1.5.5.7.48.1.5",
};

export const DIGESTS: Record<string, string> = {
  "1.3.14.3.2.26": "SHA-1",
  "2.16.840.1.101.3.4.2.1": "SHA-256",
  "2.16.840.1.101.3.4.2.2": "SHA-384",
  "2.16.840.1.101.3.4.2.3": "SHA-512",
};

export const toHex = (buf: ArrayBuffer | Uint8Array) =>
  [...(buf instanceof Uint8Array ? buf : new Uint8Array(buf))].map((b) => b.toString(16).padStart(2, "0")).join("");

export const toBase64 = (buf: ArrayBuffer | Uint8Array) => {
  let s = "";
  for (const b of buf instanceof Uint8Array ? buf : new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
};

// Malformed input (say, a corrupted stored entry) gives empty bytes, which parse as nothing.
export const fromBase64 = (b64: string) => {
  try {
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  } catch {
    return new Uint8Array();
  }
};

export const ab = (u: Uint8Array): ArrayBuffer => u.slice().buffer;

export const der = (cert: pkijs.Certificate) => new Uint8Array(cert.toSchema(true).toBER(false));

export function parseCert(bytes: Uint8Array): pkijs.Certificate | null {
  try {
    return pkijs.Certificate.fromBER(ab(bytes));
  } catch {
    return null;
  }
}

export function rdn(name: pkijs.RelativeDistinguishedNames, oid: string): string | undefined {
  const tv = name.typesAndValues.find((t) => t.type === oid);
  return tv ? String(tv.value.valueBlock.value) : undefined;
}

export const displayName = (name: pkijs.RelativeDistinguishedNames, fallback: string) => rdn(name, OID.cn) ?? rdn(name, OID.o) ?? fallback;

export const isSelfIssued = (c: pkijs.Certificate) => c.subject.isEqual(c.issuer);

export async function summarize(cert: pkijs.Certificate): Promise<CertSummary> {
  const bytes = der(cert);
  return {
    subject: displayName(cert.subject, "Unknown signer"),
    organization: rdn(cert.subject, OID.o),
    email: rdn(cert.subject, OID.email),
    issuer: displayName(cert.issuer, "Unknown issuer"),
    serial: toHex(cert.serialNumber.valueBlock.valueHexView),
    notBefore: cert.notBefore.value.getTime(),
    notAfter: cert.notAfter.value.getTime(),
    fingerprint: toHex(await crypto.subtle.digest("SHA-256", bytes)),
    selfSigned: isSelfIssued(cert),
    der: toBase64(bytes),
  };
}

// The trust list identifies services by key: the first 128 bits of SHA-256 over
// the SubjectPublicKeyInfo exactly as encoded in the certificate.
export async function keyId(cert: pkijs.Certificate): Promise<string> {
  // Hash the original bytes (tbsView keeps them), not a re-encoding.
  const f = (asn1js.fromBER(ab(cert.tbsView)).result as asn1js.Sequence).valueBlock.value;
  const spki = f[f[0].idBlock.tagClass === 3 ? 6 : 5].valueBeforeDecodeView;
  return toBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", spki.slice())).subarray(0, 16));
}

const ext = (c: pkijs.Certificate, oid: string) => c.extensions?.find((e) => e.extnID === oid);

// Key usage bits as a number with bit 0 = digitalSignature (RFC 5280 order).
export function keyUsage(c: pkijs.Certificate): number | null {
  const e = ext(c, OID.keyUsage);
  if (!e) return null;
  const bits = (e.parsedValue as asn1js.BitString).valueBlock.valueHexView;
  let n = 0;
  for (let i = 0; i < 9; i++) if (bits[i >> 3] & (0x80 >> (i & 7))) n |= 1 << i;
  return n;
}

export const extKeyUsage = (c: pkijs.Certificate): string[] | null =>
  (ext(c, OID.extKeyUsage)?.parsedValue as pkijs.ExtKeyUsage | undefined)?.keyPurposes ?? null;

export const isCA = (c: pkijs.Certificate) => !!(ext(c, OID.basicConstraints)?.parsedValue as pkijs.BasicConstraints | undefined)?.cA;

export const hasExt = (c: pkijs.Certificate, oid: string) => !!ext(c, oid);

function uris(names: pkijs.GeneralName[] | undefined): string[] {
  return (names ?? []).filter((n) => n.type === 6 && typeof n.value === "string").map((n) => n.value as string);
}

export function aiaUrls(c: pkijs.Certificate, method: string): string[] {
  const info = ext(c, OID.aia)?.parsedValue as pkijs.InfoAccess | undefined;
  return uris(info?.accessDescriptions.filter((d) => d.accessMethod === method).map((d) => d.accessLocation)).filter((u) => /^https?:/i.test(u));
}

export function crlUrls(c: pkijs.Certificate): string[] {
  const dps = ext(c, OID.crlDP)?.parsedValue as pkijs.CRLDistributionPoints | undefined;
  return (dps?.distributionPoints ?? [])
    .flatMap((dp) => (Array.isArray(dp.distributionPoint) ? uris(dp.distributionPoint) : []))
    .filter((u) => /^https?:/i.test(u));
}

// Does `issuer`'s key verify `cert`'s signature?
export async function signedBy(cert: pkijs.Certificate, issuer: pkijs.Certificate): Promise<boolean> {
  try {
    return await cert.verify(issuer);
  } catch {
    return false;
  }
}

// Walk issuer links through a pool of certificates, checking each signature.
export async function buildChain(leaf: pkijs.Certificate, pool: pkijs.Certificate[]): Promise<pkijs.Certificate[]> {
  const chain = [leaf];
  let current = leaf;
  while (chain.length < 8 && !isSelfIssued(current)) {
    let next: pkijs.Certificate | undefined;
    for (const c of pool) {
      if (c === current || chain.includes(c) || !c.subject.isEqual(current.issuer)) continue;
      if (await signedBy(current, c)) {
        next = c;
        break;
      }
    }
    if (!next) break;
    chain.push(next);
    current = next;
  }
  return chain;
}

// Certificates from DER, PEM (one or many) or a PKCS#7 bundle (.p7b / .p7c).
export function certsFromFile(bytes: Uint8Array): pkijs.Certificate[] {
  const text = new TextDecoder("latin1").decode(bytes);
  const blocks = [...text.matchAll(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g)];
  const ders = blocks.length ? blocks.map((m) => fromBase64(m[2].replace(/\s+/g, ""))) : [bytes];
  const out: pkijs.Certificate[] = [];
  for (const d of ders) {
    const asn = asn1js.fromBER(ab(d));
    if (asn.offset === -1) continue;
    try {
      const ci = new pkijs.ContentInfo({ schema: asn.result });
      if (ci.contentType === OID.signedData) {
        const sd = new pkijs.SignedData({ schema: ci.content });
        out.push(...(sd.certificates ?? []).filter((c): c is pkijs.Certificate => c instanceof pkijs.Certificate));
        continue;
      }
    } catch {
      /* not a PKCS#7 bundle */
    }
    try {
      out.push(new pkijs.Certificate({ schema: asn.result }));
    } catch {
      /* skip what isn't a certificate */
    }
  }
  return out;
}
