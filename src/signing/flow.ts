// Signing, digital IDs and trust settings: the actions behind the sheets.
// Loaded with the sheets, never on startup.

import { replaceDocument, verify } from "../actions";
import { engine } from "../engine/client";
import type { CertInfo, Rect } from "../engine/types";
import { exportFile } from "../native";
import { get, set, toast } from "../store";
import { loadSignature } from "../viewer/signature";
import { deleteId, listIds, putId, type DigitalId } from "./idStore";
import { installRelay } from "./relay";
import { webCryptoSigner } from "./signer";
import { setSigning, type PendingSign } from "./state";
import { setTrustedList, trustedList } from "./trustPrefs";

const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

const download = (data: Uint8Array, name: string, type: string) => exportFile(new Blob([data as Uint8Array<ArrayBuffer>], { type }), name);

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Digital ID";

// ---------- signing ----------

export async function sign(id: DigitalId, opts: PendingSign & { field?: string; page?: number; rect?: Rect }) {
  if (get().revision) return toast("Return to the current version to sign.", "warn");
  const saved = opts.ink ? loadSignature() : null;
  const signer = webCryptoSigner(id.key, id.chain, id.keyAlg);
  try {
    const { tbs } = await engine.signPrepare({
      chain: signer.chain,
      keyAlg: signer.keyAlg,
      name: id.name,
      reason: opts.reason || undefined,
      location: opts.location || undefined,
      contact: id.email,
      field: opts.field,
      page: opts.page,
      rect: opts.rect,
      certify: opts.certify,
      ink: saved ?? undefined,
      tsaUrl: opts.tsaUrl || undefined,
    });
    const bytes = await engine.signFinish(await signer.sign(tbs), installRelay());
    await replaceDocument(bytes);
    set({ panel: "signatures" });
    toast("Signed. Save to keep the signature.", "ok");
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), "warn");
  }
}

// ---------- digital IDs ----------

const ALGS = {
  RSA: { gen: { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, imp: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } },
  EC: { gen: { name: "ECDSA", namedCurve: "P-256" }, imp: { name: "ECDSA", namedCurve: "P-256" } },
} as const;

async function store(chain: string[], key: CryptoKey, keyAlg: "RSA" | "EC", origin: DigitalId["origin"]): Promise<DigitalId> {
  const [info] = await engine.describeCerts([chain[0]]);
  const id: DigitalId = {
    id: info.fingerprint,
    name: info.subject,
    email: info.email,
    org: info.organization,
    issuer: info.issuer,
    selfSigned: info.selfSigned,
    notAfter: info.notAfter,
    chain,
    keyAlg,
    key,
    createdAt: Date.now(),
    origin,
  };
  await putId(id);
  return id;
}

// A self-signed ID. The key is generated extractable only so an optional
// backup can be written; what is stored is a non-extractable copy.
export async function createId(who: { name: string; email?: string; org?: string }, keyAlg: "RSA" | "EC", backupPassword?: string): Promise<DigitalId> {
  const pair = (await crypto.subtle.generateKey(ALGS[keyAlg].gen, true, ["sign", "verify"])) as CryptoKeyPair;
  const cert = await engine.createCertificate(pair.publicKey, pair.privateKey, who);
  if (backupPassword) {
    // The key can't be exported later, so without the backup there is no ID.
    const backup = await engine.exportP12(pair.privateKey, [cert], backupPassword, who.name);
    const kept = await download(backup, `${safeName(who.name)}.p12`, "application/x-pkcs12").catch(() => false);
    if (!kept) throw new Error("The backup wasn't saved, so no ID was created.");
  }
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  const key = await crypto.subtle.importKey("pkcs8", pkcs8, ALGS[keyAlg].imp, false, ["sign"]);
  const id = await store([cert], key, keyAlg, "created");
  void reverify();
  return id;
}

export async function importId(file: File, password: string): Promise<DigitalId> {
  const res = await engine.importP12(new Uint8Array(await file.arrayBuffer()), password);
  const id = await store(res.chain, res.key, res.keyAlg, "imported");
  void reverify();
  return id;
}

export async function removeId(id: DigitalId) {
  await deleteId(id.id);
  void reverify();
}

export const exportCertificate = (id: DigitalId) =>
  download(fromB64(id.chain[0]), `${safeName(id.name)}.cer`, "application/pkix-cert").catch(() => toast("Couldn't save there. Try another folder.", "warn"));

export { listIds };

// ---------- trust ----------

export const describeTrusted = (): Promise<CertInfo[]> => engine.describeCerts(trustedList());

export async function importCertificates(file: File): Promise<number> {
  const certs = await engine.readCertFile(new Uint8Array(await file.arrayBuffer()));
  if (!certs.length) throw new Error("No certificates found in that file.");
  setTrustedList([...trustedList(), ...certs.map((c) => c.der)]);
  void reverify();
  return certs.length;
}

export function removeTrusted(der: string) {
  setTrustedList(trustedList().filter((d) => d !== der));
  void reverify();
}

export function reverify() {
  return get().signatures?.length ? verify() : Promise.resolve();
}

export const closeSheets = () => setSigning({ sheet: null });
