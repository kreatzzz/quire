// Revocation checks (LTV): OCSP responses and CRLs embedded in the document's
// security store (/DSS) or in the signature's adbe-revocationInfoArchival
// attribute first, then optionally online through OCSP (AIA) or CRL
// distribution points.

import * as asn1js from "asn1js";
import * as pkijs from "pkijs";
import { netFetch } from "./net";
import { ab, aiaUrls, crlUrls, extKeyUsage, hasExt, isSelfIssued, OID, signedBy } from "./pki";
import type { Revocation } from "./types";

export interface RevInfo {
  ocsps: pkijs.BasicOCSPResponse[];
  crls: pkijs.CertificateRevocationList[];
  certs: pkijs.Certificate[];
}

export const emptyRevInfo = (): RevInfo => ({ ocsps: [], crls: [], certs: [] });

export function parseOcsp(bytes: Uint8Array | ArrayBuffer): pkijs.BasicOCSPResponse | null {
  try {
    const buf = bytes instanceof Uint8Array ? ab(bytes) : bytes;
    const resp = pkijs.OCSPResponse.fromBER(buf);
    if (resp.responseStatus.valueBlock.valueDec !== 0 || !resp.responseBytes) return null;
    return pkijs.BasicOCSPResponse.fromBER(resp.responseBytes.response.valueBlock.valueHexView.slice().buffer);
  } catch {
    // Some producers embed the BasicOCSPResponse directly.
    try {
      return pkijs.BasicOCSPResponse.fromBER(bytes instanceof Uint8Array ? ab(bytes) : bytes);
    } catch {
      return null;
    }
  }
}

export function parseCrl(bytes: Uint8Array | ArrayBuffer): pkijs.CertificateRevocationList | null {
  try {
    return pkijs.CertificateRevocationList.fromBER(bytes instanceof Uint8Array ? ab(bytes) : bytes);
  } catch {
    return null;
  }
}

// RevocationInfoArchival ::= SEQUENCE { crl [0] EXPLICIT SEQUENCE OF CRL, ocsp [1] EXPLICIT SEQUENCE OF OCSPResponse, ... }
export function readAdbeArchival(signer: pkijs.SignerInfo, into: RevInfo) {
  const attr = signer.signedAttrs?.attributes.find((a) => a.type === OID.adbeRevocation);
  const seq = attr?.values[0] as asn1js.Sequence | undefined;
  for (const tagged of (seq?.valueBlock.value ?? []) as asn1js.Constructed[]) {
    const items = ((tagged.valueBlock.value[0] as asn1js.Sequence | undefined)?.valueBlock.value ?? []) as asn1js.BaseBlock[];
    for (const item of items) {
      const bytes = item.toBER(false);
      if (tagged.idBlock.tagNumber === 0) {
        const crl = parseCrl(bytes);
        if (crl) into.crls.push(crl);
      } else if (tagged.idBlock.tagNumber === 1) {
        const o = parseOcsp(bytes);
        if (o) into.ocsps.push(o);
      }
    }
  }
}

const GRACE = 24 * 3600_000;
const DAY = (t: number) => new Date(t).toISOString().slice(0, 10);

interface Finding {
  status: "good" | "revoked" | "stale";
  revokedAt?: number;
}

async function ocspSignedBy(basic: pkijs.BasicOCSPResponse, issuer: pkijs.Certificate, extra: pkijs.Certificate[]): Promise<boolean> {
  const engine = pkijs.getCrypto(true);
  const candidates = [issuer, ...(basic.certs ?? []), ...extra];
  for (const r of candidates) {
    // A delegated responder must be issued by the CA for OCSP signing.
    if (r !== issuer) {
      if (!(extKeyUsage(r) ?? []).includes(OID.ekuOcspSigning)) continue;
      if (!(await signedBy(r, issuer))) continue;
    }
    try {
      if (await engine.verifyWithPublicKey(basic.tbsResponseData.tbsView.slice(), basic.signature, r.subjectPublicKeyInfo, basic.signatureAlgorithm)) return true;
    } catch {
      /* try the next candidate */
    }
  }
  return false;
}

async function fromOcsp(basic: pkijs.BasicOCSPResponse, cert: pkijs.Certificate, issuer: pkijs.Certificate, extra: pkijs.Certificate[], at: number): Promise<Finding | null> {
  let st: { isForCertificate: boolean; status: number };
  try {
    st = await basic.getCertificateStatus(cert, issuer);
  } catch {
    return null;
  }
  if (!st.isForCertificate || st.status === 2) return null;
  if (!(await ocspSignedBy(basic, issuer, extra))) return null;
  const single = basic.tbsResponseData.responses.find((r) => r.certID.serialNumber.isEqual(cert.serialNumber));
  if (!single) return null;
  if (st.status === 1) {
    const rev = (single.certStatus as asn1js.Constructed).valueBlock.value[0] as asn1js.GeneralizedTime | undefined;
    return { status: "revoked", revokedAt: rev?.toDate().getTime() };
  }
  const thisUpdate = single.thisUpdate.getTime();
  const nextUpdate = single.nextUpdate?.getTime();
  return thisUpdate >= at - GRACE || (nextUpdate !== undefined && nextUpdate >= at) ? { status: "good" } : { status: "stale" };
}

async function fromCrl(crl: pkijs.CertificateRevocationList, cert: pkijs.Certificate, issuer: pkijs.Certificate, at: number): Promise<Finding | null> {
  if (!crl.issuer.isEqual(cert.issuer)) return null;
  try {
    if (!(await crl.verify({ issuerCertificate: issuer }))) return null;
  } catch {
    return null;
  }
  const entry = crl.revokedCertificates?.find((r) => r.userCertificate.isEqual(cert.serialNumber));
  if (entry) return { status: "revoked", revokedAt: entry.revocationDate.value.getTime() };
  const thisUpdate = crl.thisUpdate.value.getTime();
  const nextUpdate = crl.nextUpdate?.value.getTime();
  return thisUpdate >= at - GRACE || (nextUpdate !== undefined && nextUpdate >= at) ? { status: "good" } : { status: "stale" };
}

async function online(cert: pkijs.Certificate, issuer: pkijs.Certificate): Promise<Finding | null> {
  const now = Date.now();
  for (const url of aiaUrls(cert, OID.ocspMethod)) {
    try {
      const req = new pkijs.OCSPRequest();
      await req.createForCertificate(cert, { hashAlgorithm: "SHA-1", issuerCertificate: issuer });
      const body = new Uint8Array(req.toSchema(true).toBER(false));
      const basic = parseOcsp(await netFetch(url, { method: "POST", headers: { "Content-Type": "application/ocsp-request" }, body }));
      const f = basic && (await fromOcsp(basic, cert, issuer, [], now));
      if (f) return f;
    } catch {
      /* fall back to the next address or the CRL */
    }
  }
  for (const url of crlUrls(cert)) {
    try {
      const crl = parseCrl(await netFetch(url));
      const f = crl && (await fromCrl(crl, cert, issuer, now));
      if (f) return f;
    } catch {
      /* try the next one */
    }
  }
  return null;
}

async function checkOne(cert: pkijs.Certificate, issuer: pkijs.Certificate, info: RevInfo, at: number, allowOnline: boolean): Promise<(Finding & { source: "embedded" | "online" }) | "offline-failed" | null> {
  const found: Finding[] = [];
  for (const o of info.ocsps) {
    const f = await fromOcsp(o, cert, issuer, info.certs, at);
    if (f) found.push(f);
  }
  for (const c of info.crls) {
    const f = await fromCrl(c, cert, issuer, at);
    if (f) found.push(f);
  }
  const revoked = found.find((f) => f.status === "revoked");
  if (revoked) return { ...revoked, source: "embedded" };
  if (found.some((f) => f.status === "good")) return { status: "good", source: "embedded" };
  if (allowOnline) {
    const f = await online(cert, issuer);
    if (f) return { ...f, source: "online" };
    return "offline-failed";
  }
  return found.length ? { status: "stale", source: "embedded" } : null;
}

// Check the signer's certificate and the CAs above it, up to the anchor.
export async function checkRevocation(chain: pkijs.Certificate[], info: RevInfo, at: number, allowOnline: boolean): Promise<Revocation> {
  const leaf = chain[0];
  if (isSelfIssued(leaf)) return { status: "not-checked", detail: "Self-signed certificates have no revocation service." };
  if (chain.length < 2) return { status: "not-checked", detail: "The issuer's certificate isn't available." };

  let leafResult: Revocation | null = null;
  for (let i = 0; i < chain.length - 1; i++) {
    const cert = chain[i];
    if (i > 0 && (isSelfIssued(cert) || hasExt(cert, OID.ocspNoCheck))) break;
    const r = await checkOne(cert, chain[i + 1], info, at, allowOnline);
    if (r && r !== "offline-failed" && r.status === "revoked") {
      const before = r.revokedAt !== undefined && r.revokedAt <= at;
      return {
        status: "revoked",
        source: r.source,
        revokedAt: r.revokedAt,
        detail: `${i === 0 ? "The signer's certificate" : "An issuing certificate"} was revoked${r.revokedAt ? ` on ${DAY(r.revokedAt)}` : ""}, ${before ? "before" : "after"} signing.`,
      };
    }
    if (i === 0) {
      if (r === "offline-failed") leafResult = { status: "unknown", source: "online", detail: "Couldn't check online. The certificate authority didn't answer, or the browser blocked the request." };
      else if (!r) leafResult = { status: "not-checked", detail: "The document contains no revocation information for this certificate." };
      else if (r.status === "stale") leafResult = { status: "unknown", source: r.source, detail: "The embedded revocation information is older than the signature." };
      else leafResult = { status: "good", source: r.source };
    }
  }
  return leafResult ?? { status: "not-checked" };
}
