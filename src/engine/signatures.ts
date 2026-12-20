// Digital signature verification. MuPDF finds the signature dictionaries;
// this module checks the CMS/PKCS#7 blobs with PKI.js on top of WebCrypto.
// Loaded lazily by the worker, only for documents that contain signatures.

import * as asn1js from "asn1js";
import * as pkijs from "pkijs";
import { parsePdfDate } from "./pdfDate";
import type { CertSummary, Rect, SignatureReport, Trust } from "./types";

export interface RawSignature {
  field: string;
  page: number | null;
  rect: Rect | null;
  byteRange: number[];
  contents: Uint8Array;
  subFilter: string;
  name?: string;
  reason?: string;
  location?: string;
  contact?: string;
  m?: string;
  certified?: SignatureReport["certified"];
}

const OID = {
  cn: "2.5.4.3",
  o: "2.5.4.10",
  email: "1.2.840.113549.1.9.1",
  signingTime: "1.2.840.113549.1.9.5",
  timestampToken: "1.2.840.113549.1.9.16.2.14",
};

const DIGESTS: Record<string, string> = {
  "1.3.14.3.2.26": "SHA-1",
  "2.16.840.1.101.3.4.2.1": "SHA-256",
  "2.16.840.1.101.3.4.2.2": "SHA-384",
  "2.16.840.1.101.3.4.2.3": "SHA-512",
};

const toHex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

const toBase64 = (buf: ArrayBuffer) => {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
};

const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;

function rdn(name: pkijs.RelativeDistinguishedNames, oid: string): string | undefined {
  const tv = name.typesAndValues.find((t) => t.type === oid);
  return tv ? String(tv.value.valueBlock.value) : undefined;
}

async function summarize(cert: pkijs.Certificate): Promise<CertSummary> {
  const der = cert.toSchema(true).toBER(false);
  const subject = rdn(cert.subject, OID.cn) ?? rdn(cert.subject, OID.o) ?? "Unknown signer";
  const issuer = rdn(cert.issuer, OID.cn) ?? rdn(cert.issuer, OID.o) ?? "Unknown issuer";
  return {
    subject,
    organization: rdn(cert.subject, OID.o),
    email: rdn(cert.subject, OID.email),
    issuer,
    serial: toHex(cert.serialNumber.valueBlock.valueHexView.slice().buffer),
    notBefore: cert.notBefore.value.getTime(),
    notAfter: cert.notAfter.value.getTime(),
    fingerprint: toHex(await crypto.subtle.digest("SHA-256", der)),
    selfSigned: JSON.stringify(cert.subject.toJSON()) === JSON.stringify(cert.issuer.toJSON()),
    der: toBase64(der),
  };
}

// Walk issuer links through the certificates embedded in the signature.
function buildChain(leaf: pkijs.Certificate, pool: pkijs.Certificate[]): pkijs.Certificate[] {
  const chain = [leaf];
  let current = leaf;
  while (chain.length < 8) {
    if (current.subject.isEqual(current.issuer)) break;
    const next = pool.find((c) => c !== current && c.subject.isEqual(current.issuer));
    if (!next || chain.includes(next)) break;
    chain.push(next);
    current = next;
  }
  return chain;
}

function countEOF(bytes: Uint8Array, end: number): number {
  let n = 0;
  for (let i = 0; i + 5 <= end; i++) {
    // "%%EOF"
    if (bytes[i] === 37 && bytes[i + 1] === 37 && bytes[i + 2] === 69 && bytes[i + 3] === 79 && bytes[i + 4] === 70) n++;
  }
  return Math.max(n, 1);
}

async function readTimestamp(signer: pkijs.SignerInfo): Promise<number | undefined> {
  const attr = signer.unsignedAttrs?.attributes.find((a) => a.type === OID.timestampToken);
  if (!attr) return undefined;
  try {
    const ci = new pkijs.ContentInfo({ schema: attr.values[0] });
    const sd = new pkijs.SignedData({ schema: ci.content });
    const eContent = sd.encapContentInfo.eContent;
    if (!eContent) return undefined;
    const tst = pkijs.TSTInfo.fromBER(eContent.getValue());
    return tst.genTime.getTime();
  } catch {
    return undefined;
  }
}

function signingTimeAttr(signer: pkijs.SignerInfo): number | undefined {
  const attr = signer.signedAttrs?.attributes.find((a) => a.type === OID.signingTime);
  const v = attr?.values[0] as asn1js.UTCTime | asn1js.GeneralizedTime | undefined;
  return v?.toDate?.().getTime();
}

export async function verifySignatures(
  file: Uint8Array,
  raws: RawSignature[],
  trustedB64: string[],
): Promise<SignatureReport[]> {
  const trusted = trustedB64.flatMap((b64) => {
    try {
      return [pkijs.Certificate.fromBER(fromBase64(b64))];
    } catch {
      return [];
    }
  });
  // Ignore trailing whitespace after the final %%EOF when judging coverage.
  let fileEnd = file.length;
  while (fileEnd > 0 && (file[fileEnd - 1] === 10 || file[fileEnd - 1] === 13 || file[fileEnd - 1] === 32)) fileEnd--;
  const totalRevisions = countEOF(file, file.length);

  const reports: SignatureReport[] = [];
  for (const raw of raws) reports.push(await verifyOne(file, fileEnd, totalRevisions, raw, trusted));
  return reports;
}

async function verifyOne(
  file: Uint8Array,
  fileEnd: number,
  totalRevisions: number,
  raw: RawSignature,
  trusted: pkijs.Certificate[],
): Promise<SignatureReport> {
  const problems: string[] = [];
  const [a, b, c, d] = raw.byteRange;
  const signedLength = c + d;
  const report: SignatureReport = {
    field: raw.field,
    page: raw.page,
    rect: raw.rect,
    signer: raw.name ?? "Unknown signer",
    reason: raw.reason,
    location: raw.location,
    contact: raw.contact,
    signedAt: parsePdfDate(raw.m),
    subFilter: raw.subFilter,
    digest: "—",
    certified: raw.certified,
    integrity: "unsupported",
    coversWholeFile: signedLength >= fileEnd,
    revision: countEOF(file, Math.min(signedLength, file.length)),
    trust: "unknown",
    certValidAtSigning: false,
    certificate: null,
    chain: [],
    problems,
    signedLength,
  };

  if (raw.byteRange.length !== 4 || a !== 0 || b <= 0 || c <= b || signedLength > file.length) {
    report.integrity = "broken";
    problems.push("The signed byte range is malformed or points outside the file.");
    return report;
  }

  const signed = new Uint8Array(b + d);
  signed.set(file.subarray(a, a + b), 0);
  signed.set(file.subarray(c, c + d), b);

  let sd: pkijs.SignedData;
  try {
    const asn1 = asn1js.fromBER(raw.contents.slice().buffer);
    if (asn1.offset === -1) throw new Error("bad DER");
    sd = new pkijs.SignedData({ schema: new pkijs.ContentInfo({ schema: asn1.result }).content });
  } catch {
    report.integrity = "broken";
    problems.push("The signature data could not be decoded.");
    return report;
  }

  const signerInfo = sd.signerInfos[0];
  report.digest = DIGESTS[signerInfo?.digestAlgorithm.algorithmId] ?? signerInfo?.digestAlgorithm.algorithmId ?? "—";
  report.signedAt ??= signerInfo ? signingTimeAttr(signerInfo) : undefined;
  report.timestamp = signerInfo ? await readTimestamp(signerInfo) : undefined;

  const detached = /detached/i.test(raw.subFilter);
  const sha1Embedded = raw.subFilter === "adbe.pkcs7.sha1";
  if (!detached && !sha1Embedded) {
    problems.push(`Signature format ${raw.subFilter || "(none)"} is not supported.`);
    return report;
  }

  let signer: pkijs.Certificate | null = null;
  try {
    const res = await sd.verify({
      signer: 0,
      data: detached ? signed.buffer : undefined,
      extendedMode: true,
      checkChain: false,
    });
    signer = res.signerCertificate ?? null;
    let ok = !!res.signatureVerified;
    if (ok && sha1Embedded) {
      const embedded = sd.encapContentInfo.eContent?.getValue();
      const actual = await crypto.subtle.digest("SHA-1", signed);
      ok = !!embedded && toHex(embedded) === toHex(actual);
    }
    report.integrity = ok ? "intact" : "broken";
  } catch (e) {
    const err = e as { signerCertificate?: pkijs.Certificate | null; message?: string };
    signer = err.signerCertificate ?? null;
    report.integrity = "broken";
  }
  if (report.integrity === "broken") problems.push("The document's bytes no longer match what was signed.");

  const pool = (sd.certificates ?? []).filter((x): x is pkijs.Certificate => x instanceof pkijs.Certificate);
  signer ??= pool[0] ?? null;
  if (!signer) {
    problems.push("No signer certificate is embedded in the signature.");
    return report;
  }

  const chain = buildChain(signer, pool);
  report.chain = await Promise.all(chain.map(summarize));
  report.certificate = report.chain[0];
  if (!raw.name) report.signer = report.certificate.subject;

  const when = report.timestamp ?? report.signedAt ?? Date.now();
  report.certValidAtSigning = when >= report.certificate.notBefore && when <= report.certificate.notAfter;
  if (!report.certValidAtSigning) problems.push("The signer's certificate was not valid at the time of signing.");

  report.trust = await evaluateTrust(signer, pool, trusted, report.chain, new Date(when));
  if (!report.coversWholeFile) {
    const later = totalRevisions - report.revision;
    problems.push(
      later > 0
        ? `The document has ${later} later revision${later === 1 ? "" : "s"} after this signature.`
        : "Bytes were appended after this signature.",
    );
  }
  return report;
}

async function evaluateTrust(
  signer: pkijs.Certificate,
  pool: pkijs.Certificate[],
  trusted: pkijs.Certificate[],
  chain: CertSummary[],
  checkDate: Date,
): Promise<Trust> {
  if (!trusted.length) return "unknown";
  const trustedPrints = new Set(
    await Promise.all(
      trusted.map(async (t) => toHex(await crypto.subtle.digest("SHA-256", t.toSchema(true).toBER(false)))),
    ),
  );
  // Pinned directly: the user said "I trust this signer".
  if (chain.some((c) => trustedPrints.has(c.fingerprint)) && chain.length === 1) return "trusted";
  try {
    const engine = new pkijs.CertificateChainValidationEngine({
      trustedCerts: trusted,
      certs: [signer, ...pool.filter((c) => c !== signer)],
      checkDate,
    });
    const res = await engine.verify();
    if (res.result) return "trusted";
  } catch {
    // fall through
  }
  return chain.some((c) => trustedPrints.has(c.fingerprint)) ? "trusted" : "unknown";
}
