// Digital IDs: self-signed certificates made in the browser, and PKCS#12
// (.p12 / .pfx) import and export. Runs in the worker; private keys arrive and
// leave as CryptoKeys (structured-cloneable, so they can stay non-extractable).

import * as asn1js from "asn1js";
import * as pkijs from "pkijs";
import { bmpPassword, des3Decrypt, pkcs12Kdf, rc2Decrypt } from "./legacy";
import { ab, buildChain, der, displayName, isCA, parseCert, toBase64 } from "./pki";

type Hash = "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512";
const HASHES: Record<string, Hash> = {
  "1.3.14.3.2.26": "SHA-1",
  "2.16.840.1.101.3.4.2.1": "SHA-256",
  "2.16.840.1.101.3.4.2.2": "SHA-384",
  "2.16.840.1.101.3.4.2.3": "SHA-512",
  "1.2.840.113549.2.7": "SHA-1", // hmacWithSHA1
  "1.2.840.113549.2.9": "SHA-256",
  "1.2.840.113549.2.10": "SHA-384",
  "1.2.840.113549.2.11": "SHA-512",
};
const P12 = {
  data: "1.2.840.113549.1.7.1",
  encryptedData: "1.2.840.113549.1.7.6",
  keyBag: "1.2.840.113549.1.12.10.1.1",
  shroudedKeyBag: "1.2.840.113549.1.12.10.1.2",
  certBag: "1.2.840.113549.1.12.10.1.3",
  x509: "1.2.840.113549.1.9.22.1",
  localKeyId: "1.2.840.113549.1.9.21",
  friendlyName: "1.2.840.113549.1.9.20",
  pbes2: "1.2.840.113549.1.5.13",
  pbkdf2: "1.2.840.113549.1.5.12",
  aes: { "2.16.840.1.101.3.4.1.2": 16, "2.16.840.1.101.3.4.1.22": 24, "2.16.840.1.101.3.4.1.42": 32 } as Record<string, number>,
  des3: "1.2.840.113549.3.7",
  rsa: "1.2.840.113549.1.1.1",
  ec: "1.2.840.10045.2.1",
};
// PKCS#12 PBES1: [key length, cipher]
const PBE1: Record<string, [number, "3des" | "rc2", number?]> = {
  "1.2.840.113549.1.12.1.3": [24, "3des"],
  "1.2.840.113549.1.12.1.4": [16, "3des"],
  "1.2.840.113549.1.12.1.5": [16, "rc2", 128],
  "1.2.840.113549.1.12.1.6": [5, "rc2", 40],
};
const CURVES: Record<string, string> = { "1.2.840.10045.3.1.7": "P-256", "1.3.132.0.34": "P-384", "1.3.132.0.35": "P-521" };

const seq = (b: asn1js.BaseBlock) => (b as asn1js.Sequence).valueBlock.value;
const oidOf = (b: asn1js.BaseBlock) => (b as asn1js.ObjectIdentifier).valueBlock.toString();
const intOf = (b: asn1js.BaseBlock | undefined) => (b ? (b as asn1js.Integer).valueBlock.valueDec : 1);
const parse = (bytes: Uint8Array | ArrayBuffer) => {
  const r = asn1js.fromBER(bytes instanceof Uint8Array ? ab(bytes) : bytes);
  if (r.offset === -1) throw new Error("That file isn't a valid .p12 or .pfx.");
  return r.result;
};
// The bytes of an OCTET STRING, primitive or constructed, tagged or not.
function octets(b: asn1js.BaseBlock): Uint8Array {
  const block = b as asn1js.Constructed & asn1js.Primitive;
  if (block.idBlock.isConstructed) {
    const parts = (block.valueBlock.value as asn1js.BaseBlock[]).map(octets);
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
  return new Uint8Array(block.valueBlock.valueHexView);
}
const explicit0 = (b: asn1js.BaseBlock) => (b as asn1js.Constructed).valueBlock.value[0];

async function decrypt(alg: asn1js.BaseBlock, data: Uint8Array, password: string): Promise<Uint8Array> {
  const [oidB, params] = seq(alg);
  const oid = oidOf(oidB);
  const pbe1 = PBE1[oid];
  if (pbe1) {
    const [salt, iter] = seq(params);
    const pw = bmpPassword(password);
    const key = await pkcs12Kdf("SHA-1", pw, octets(salt), intOf(iter), 1, pbe1[0]);
    const iv = await pkcs12Kdf("SHA-1", pw, octets(salt), intOf(iter), 2, 8);
    return pbe1[1] === "3des" ? des3Decrypt(key, iv, data) : rc2Decrypt(key, pbe1[2]!, iv, data);
  }
  if (oid !== P12.pbes2) throw new Error("This file uses an encryption Quire doesn't support.");
  const [kdf, scheme] = seq(params);
  const [kdfOid, kdfParams] = seq(kdf);
  if (oidOf(kdfOid) !== P12.pbkdf2) throw new Error("This file uses a key derivation Quire doesn't support.");
  const kp = seq(kdfParams);
  const salt = octets(kp[0]);
  const iterations = intOf(kp[1]);
  const prf = kp.find((x) => x instanceof asn1js.Sequence);
  const hash = prf ? HASHES[oidOf(seq(prf)[0])] : "SHA-1";
  const [encOid, ivB] = seq(scheme);
  const enc = oidOf(encOid);
  const keyLen = P12.aes[enc] ?? (enc === P12.des3 ? 24 : 0);
  if (!keyLen || !hash) throw new Error("This file uses an encryption Quire doesn't support.");
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const key = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: ab(salt), iterations, hash }, base, keyLen * 8));
  const iv = octets(ivB);
  if (enc === P12.des3) return des3Decrypt(key, iv, data);
  const k = await crypto.subtle.importKey("raw", key, "AES-CBC", false, ["decrypt"]);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CBC", iv: ab(iv) }, k, ab(data)));
}

async function checkMac(macData: asn1js.BaseBlock, content: Uint8Array, password: string): Promise<boolean> {
  const [digestInfo, saltB, iterB] = seq(macData);
  const [algId, digestB] = seq(digestInfo);
  const hash = HASHES[oidOf(seq(algId)[0])];
  if (!hash) return true; // PBMAC1 and friends: rely on decryption failing instead
  const expected = octets(digestB);
  // An empty password is encoded either as two NUL bytes or as nothing.
  for (const pw of password ? [bmpPassword(password)] : [bmpPassword(""), new Uint8Array()]) {
    const key = await pkcs12Kdf(hash, pw, octets(saltB), intOf(iterB), 3, expected.length);
    const k = await crypto.subtle.importKey("raw", ab(key), { name: "HMAC", hash }, false, ["sign"]);
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, ab(content)));
    if (mac.length === expected.length && mac.every((b, i) => b === expected[i])) return true;
  }
  return false;
}

function keyAlgorithm(pkcs8: Uint8Array): { alg: RsaHashedImportParams | EcKeyImportParams; keyAlg: "RSA" | "EC" } {
  const [, algId] = seq(parse(pkcs8));
  const [oid, param] = seq(algId);
  if (oidOf(oid) === P12.rsa) return { alg: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, keyAlg: "RSA" };
  if (oidOf(oid) === P12.ec) {
    const namedCurve = CURVES[oidOf(param)];
    if (namedCurve) return { alg: { name: "ECDSA", namedCurve }, keyAlg: "EC" };
  }
  throw new Error("Only RSA and ECDSA (P-256, P-384, P-521) keys are supported.");
}

export interface ImportedId {
  chain: string[];
  key: CryptoKey;
  keyAlg: "RSA" | "EC";
  name: string;
}

export async function importP12(bytes: Uint8Array, password: string): Promise<ImportedId> {
  const pfx = seq(parse(bytes));
  const authSafe = seq(pfx[1]);
  if (oidOf(authSafe[0]) !== P12.data) throw new Error("Public-key protected .p12 files aren't supported.");
  const content = octets(explicit0(authSafe[1]));
  if (pfx[2] && !(await checkMac(pfx[2], content, password))) throw new Error("Wrong password.");

  const keys: Uint8Array[] = [];
  const certs: pkijs.Certificate[] = [];
  for (const ci of seq(parse(content))) {
    const [type, body] = seq(ci);
    let safe: Uint8Array;
    if (oidOf(type) === P12.data) safe = octets(explicit0(body));
    else if (oidOf(type) === P12.encryptedData) {
      const [, eci] = seq(explicit0(body));
      const [, alg, data] = seq(eci);
      try {
        safe = await decrypt(alg, octets(data), password);
      } catch (e) {
        throw e instanceof Error && /support/.test(e.message) ? e : new Error("Wrong password.");
      }
    } else continue;
    for (const bag of seq(parse(safe))) {
      const [id, value] = seq(bag);
      const v = explicit0(value);
      switch (oidOf(id)) {
        case P12.keyBag:
          keys.push(new Uint8Array(v.toBER(false)));
          break;
        case P12.shroudedKeyBag: {
          const [alg, data] = seq(v);
          try {
            keys.push(await decrypt(alg, octets(data), password));
          } catch (e) {
            throw e instanceof Error && /support/.test(e.message) ? e : new Error("Wrong password.");
          }
          break;
        }
        case P12.certBag: {
          const [certType, certValue] = seq(v);
          const c = oidOf(certType) === P12.x509 ? parseCert(octets(explicit0(certValue))) : null;
          if (c) certs.push(c);
        }
      }
    }
  }
  if (!keys.length) throw new Error("The file contains no private key.");
  if (!certs.length) throw new Error("The file contains no certificate.");

  // The leaf is the certificate whose public key verifies a test signature.
  const { alg, keyAlg } = keyAlgorithm(keys[0]);
  const key = await crypto.subtle.importKey("pkcs8", ab(keys[0]), alg, false, ["sign"]);
  const probe = crypto.getRandomValues(new Uint8Array(32));
  const sigAlg = keyAlg === "EC" ? { name: "ECDSA", hash: "SHA-256" } : { name: "RSASSA-PKCS1-v1_5" };
  const sig = await crypto.subtle.sign(sigAlg, key, probe);
  let leaf: pkijs.Certificate | undefined;
  for (const c of certs) {
    try {
      const pub = await crypto.subtle.importKey("spki", c.subjectPublicKeyInfo.toSchema().toBER(false), alg, false, ["verify"]);
      if (await crypto.subtle.verify(sigAlg, pub, sig, probe)) {
        leaf = c;
        break;
      }
    } catch {
      /* different key type */
    }
  }
  if (!leaf) throw new Error("None of the certificates matches the private key.");
  const chain = await buildChain(leaf, certs);
  return { chain: chain.map((c) => toBase64(der(c))), key, keyAlg, name: displayName(leaf.subject, "Digital ID") };
}

// ---------- create ----------

const ext = (extnID: string, critical: boolean, value: asn1js.BaseBlock) => new pkijs.Extension({ extnID, critical, extnValue: value.toBER(false) });

export async function createCertificate(publicKey: CryptoKey, privateKey: CryptoKey, who: { name: string; email?: string; org?: string; years?: number }): Promise<string> {
  const cert = new pkijs.Certificate();
  cert.version = 2;
  const serial = crypto.getRandomValues(new Uint8Array(16));
  serial[0] &= 0x7f;
  cert.serialNumber = new asn1js.Integer({ valueHex: serial.buffer });
  const name = cert.subject;
  name.typesAndValues.push(new pkijs.AttributeTypeAndValue({ type: "2.5.4.3", value: new asn1js.Utf8String({ value: who.name }) }));
  if (who.org) name.typesAndValues.push(new pkijs.AttributeTypeAndValue({ type: "2.5.4.10", value: new asn1js.Utf8String({ value: who.org }) }));
  if (who.email) name.typesAndValues.push(new pkijs.AttributeTypeAndValue({ type: "1.2.840.113549.1.9.1", value: new asn1js.IA5String({ value: who.email }) }));
  cert.issuer.typesAndValues = [...name.typesAndValues];
  const now = Date.now();
  cert.notBefore.value = new Date(now - 60_000);
  cert.notAfter.value = new Date(now + (who.years ?? 5) * 365.25 * 86400_000);
  await cert.subjectPublicKeyInfo.importKey(publicKey);
  const ski = await crypto.subtle.digest("SHA-1", cert.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView.slice());
  cert.extensions = [
    ext("2.5.29.19", true, new pkijs.BasicConstraints({ cA: false }).toSchema()),
    // digitalSignature + nonRepudiation
    ext("2.5.29.15", true, new asn1js.BitString({ valueHex: new Uint8Array([0xc0]).buffer, unusedBits: 6 })),
    ext("2.5.29.37", false, new pkijs.ExtKeyUsage({ keyPurposes: ["1.3.6.1.5.5.7.3.36", "1.3.6.1.5.5.7.3.4"] }).toSchema()),
    ext("2.5.29.14", false, new asn1js.OctetString({ valueHex: ski })),
  ];
  await cert.sign(privateKey, "SHA-256");
  return toBase64(der(cert));
}

// ---------- export ----------

const ctx = (n: number, inner: asn1js.BaseBlock) => new asn1js.Constructed({ idBlock: { tagClass: 3, tagNumber: n }, value: [inner] });
const oid = (value: string) => new asn1js.ObjectIdentifier({ value });
const octet = (b: Uint8Array | ArrayBuffer) => new asn1js.OctetString({ valueHex: b instanceof Uint8Array ? ab(b) : b });
const attrSet = (type: string, value: asn1js.BaseBlock) => new asn1js.Sequence({ value: [oid(type), new asn1js.Set({ value: [value] })] });

// PBES2 with PBKDF2-HMAC-SHA256 and AES-256-CBC, as OpenSSL 3 writes by default.
async function encrypt(data: Uint8Array, password: string): Promise<{ alg: asn1js.Sequence; data: Uint8Array }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const iterations = 100_000;
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, base, { name: "AES-CBC", length: 256 }, false, ["encrypt"]);
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CBC", iv }, key, ab(data)));
  const alg = new asn1js.Sequence({
    value: [
      oid(P12.pbes2),
      new asn1js.Sequence({
        value: [
          new asn1js.Sequence({ value: [oid(P12.pbkdf2), new asn1js.Sequence({ value: [octet(salt), new asn1js.Integer({ value: iterations }), new asn1js.Sequence({ value: [oid("1.2.840.113549.2.9"), new asn1js.Null()] })] })] }),
          new asn1js.Sequence({ value: [oid("2.16.840.1.101.3.4.1.42"), octet(iv)] }),
        ],
      }),
    ],
  });
  return { alg, data: out };
}

export async function exportP12(key: CryptoKey, chain: string[], password: string, friendly: string): Promise<Uint8Array> {
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", key));
  const localId = new Uint8Array(await crypto.subtle.digest("SHA-1", ab(Uint8Array.from(atob(chain[0]), (c) => c.charCodeAt(0)))));
  const keyAttrs = new asn1js.Set({ value: [attrSet(P12.localKeyId, octet(localId)), attrSet(P12.friendlyName, new asn1js.BmpString({ value: friendly }))] });

  const shrouded = await encrypt(pkcs8, password);
  const keyBag = new asn1js.Sequence({ value: [oid(P12.shroudedKeyBag), ctx(0, new asn1js.Sequence({ value: [shrouded.alg, octet(shrouded.data)] })), keyAttrs] });
  const certBags = chain.map((b64, i) => {
    const bag = new asn1js.Sequence({ value: [oid(P12.x509), ctx(0, octet(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))))] });
    return new asn1js.Sequence({ value: [oid(P12.certBag), ctx(0, bag), ...(i === 0 ? [new asn1js.Set({ value: [attrSet(P12.localKeyId, octet(localId))] })] : [])] });
  });

  const certSafe = await encrypt(new Uint8Array(new asn1js.Sequence({ value: certBags }).toBER(false)), password);
  const encryptedData = new asn1js.Sequence({
    value: [new asn1js.Integer({ value: 0 }), new asn1js.Sequence({ value: [oid(P12.data), certSafe.alg, new asn1js.Primitive({ idBlock: { tagClass: 3, tagNumber: 0 }, valueHex: ab(certSafe.data) })] })],
  });
  const authSafe = new Uint8Array(
    new asn1js.Sequence({
      value: [
        new asn1js.Sequence({ value: [oid(P12.encryptedData), ctx(0, encryptedData)] }),
        new asn1js.Sequence({ value: [oid(P12.data), ctx(0, octet(new Uint8Array(new asn1js.Sequence({ value: [keyBag] }).toBER(false))))] }),
      ],
    }).toBER(false),
  );

  const macSalt = crypto.getRandomValues(new Uint8Array(16));
  const macIter = 2048;
  const macKey = await pkcs12Kdf("SHA-256", bmpPassword(password), macSalt, macIter, 3, 32);
  const hk = await crypto.subtle.importKey("raw", ab(macKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", hk, ab(authSafe));
  const macData = new asn1js.Sequence({
    value: [
      new asn1js.Sequence({ value: [new asn1js.Sequence({ value: [oid("2.16.840.1.101.3.4.2.1"), new asn1js.Null()] }), octet(mac)] }),
      octet(macSalt),
      new asn1js.Integer({ value: macIter }),
    ],
  });
  const pfx = new asn1js.Sequence({ value: [new asn1js.Integer({ value: 3 }), new asn1js.Sequence({ value: [oid(P12.data), ctx(0, octet(authSafe))] }), macData] });
  return new Uint8Array(pfx.toBER(false));
}

// Names for the digital IDs list.
export function describeId(chain: string[]) {
  const c = parseCert(Uint8Array.from(atob(chain[0]), (x) => x.charCodeAt(0)));
  if (!c) return null;
  return { issuer: displayName(c.issuer, ""), selfSigned: c.subject.isEqual(c.issuer), notAfter: c.notAfter.value.getTime(), ca: isCA(c) };
}
