// End-to-end signing check: bun scripts/sign-check.ts
// Needs the fixtures (cd fixtures && uv run make_fixtures.py).
//  1. Creates digital IDs (RSA-2048 and ECDSA P-256) the way the app does.
//  2. Signs fixtures with Quire's signer: new visible field, existing empty
//     field, a certification signature, and on top of a two-signature document.
//  3. Re-verifies with Quire's verifier and independently with pyHanko and
//     `openssl cms -verify`.
//  4. Round-trips the ID through .p12 export/import, and imports a legacy
//     (3DES / RC2-40) .p12 made by OpenSSL.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SignatureReport, SignSpec } from "../src/engine/types";
import { webCryptoSigner, type Signer } from "../src/signing/signer";
import { arrayBuffer, loadWorker } from "./harness";

const call = await loadWorker();
const out = new URL("../fixtures/out/", import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), "quire-sign-"));
let failures = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures++;
};

async function makeId(keyAlg: "RSA" | "EC", name: string) {
  const alg = keyAlg === "RSA" ? { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" } : { name: "ECDSA", namedCurve: "P-256" };
  const pair = (await crypto.subtle.generateKey(alg, true, ["sign", "verify"])) as CryptoKeyPair;
  const cert = await call<string>("createCertificate", pair.publicKey, pair.privateKey, { name, email: "test@example.com", org: "Quire Tests" });
  return { pair, signer: webCryptoSigner(pair.privateKey, [cert], keyAlg) };
}

async function open(path: string) {
  const res = await call<{ kind: string }>("open", arrayBuffer(readFileSync(path)));
  if (res.kind !== "ok") throw new Error(`can't open ${path}`);
}

async function sign(src: string, dst: string, signer: Signer, spec: Partial<SignSpec>) {
  await open(src);
  const { tbs } = await call<{ tbs: Uint8Array }>("signPrepare", { chain: signer.chain, keyAlg: signer.keyAlg, name: "Test Signer", reason: "Quire sign-check", ...spec });
  const signed = await call<Uint8Array>("signFinish", await signer.sign(tbs));
  writeFileSync(dst, signed);
  await open(dst);
  return call<SignatureReport[]>("signatures", { trusted: [], ids: signer.chain, eutl: true });
}

const pem = (b64: string) => `-----BEGIN CERTIFICATE-----\n${b64.match(/.{1,64}/g)!.join("\n")}\n-----END CERTIFICATE-----\n`;

function pyhanko(pdf: string, cert: string): { intact: boolean; valid: boolean; trusted: boolean; coverage: string; field: string }[] {
  const certFile = join(tmp, "id.pem");
  writeFileSync(certFile, cert);
  const txt = execFileSync("uv", ["run", "--quiet", "validate.py", pdf, certFile], { cwd: new URL("../fixtures/", import.meta.url).pathname, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return txt.trim().split("\n").map((l) => JSON.parse(l));
}

// Extract /Contents and the byte range of the last signature, then let OpenSSL verify it.
function opensslVerify(pdf: string, cert: string): boolean {
  const bytes = readFileSync(pdf);
  const text = bytes.toString("latin1");
  const m = [...text.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)].pop()!;
  const [a, b, c, d] = m.slice(1).map(Number);
  const hex = text.slice(a + b + 1, c - 1).replace(/(00)+$/, "");
  writeFileSync(join(tmp, "sig.der"), Buffer.from(hex.length % 2 ? hex + "0" : hex, "hex"));
  writeFileSync(join(tmp, "data.bin"), Buffer.concat([bytes.subarray(a, a + b), bytes.subarray(c, c + d)]));
  writeFileSync(join(tmp, "ca.pem"), cert);
  try {
    execFileSync("openssl", ["cms", "-verify", "-binary", "-inform", "DER", "-in", join(tmp, "sig.der"), "-content", join(tmp, "data.bin"), "-CAfile", join(tmp, "ca.pem"), "-purpose", "any", "-out", "/dev/null"], { stdio: "pipe" });
    return true;
  } catch (e) {
    console.log(String((e as { stderr?: Buffer }).stderr ?? e));
    return false;
  }
}

const rsa = await makeId("RSA", "Test Signer RSA");
const ec = await makeId("EC", "Test Signer EC");
const ink = { strokes: [[[0, 0.1], [0.3, 0.25], [0.6, 0.05], [1, 0.2]] as [number, number][]], aspect: 0.3 };

// 1. A new visible field on a document that already has a signature.
{
  const dst = join(out, "quire-signed.pdf");
  const sigs = await sign(join(out, "signed.pdf"), dst, rsa.signer, { page: 0, rect: [72, 722, 300, 790], ink, location: "Lisbon" });
  check(sigs.length === 2, "two signatures after signing signed.pdf");
  check(sigs[0].integrity === "intact" && !sigs[0].coversWholeFile, "earlier signature still intact, now followed by a revision");
  const mine = sigs[1];
  check(mine.integrity === "intact" && mine.coversWholeFile, "new signature intact and covers the whole file");
  check(mine.trust === "trusted" && mine.trustSource === "Your digital ID on this device", `new signature trusted as the user's ID (${mine.trust}, ${mine.trustSource})`);
  check(mine.subFilter === "ETSI.CAdES.detached" && mine.page === 0 && !!mine.rect, "PAdES sub-filter and visible widget");
  const py = pyhanko(dst, pem(rsa.signer.chain[0]));
  check(py.length === 2 && py.every((s) => s.intact && s.valid), "pyHanko: both signatures intact and valid");
  check(py[1].trusted && py[1].coverage === "ENTIRE_FILE", "pyHanko: new signature trusted, covers the entire file");
  check(opensslVerify(dst, pem(rsa.signer.chain[0])), "openssl cms -verify accepts the new signature");
}

// 2. An existing empty field, with an ECDSA key.
{
  const dst = join(out, "quire-signed-field.pdf");
  const sigs = await sign(join(out, "signed-then-modified.pdf"), dst, ec.signer, { field: "Countersign" });
  check(sigs.length === 2 && sigs[1].field === "Countersign" && sigs[1].integrity === "intact" && sigs[1].trust === "trusted", "ECDSA signature in the existing Countersign field");
  const py = pyhanko(dst, pem(ec.signer.chain[0]));
  check(py.every((s) => s.intact && s.valid) && py[1].trusted, "pyHanko: ECDSA field signature valid and trusted");
  check(opensslVerify(dst, pem(ec.signer.chain[0])), "openssl cms -verify accepts the ECDSA signature");
}

// 3. On top of two earlier signatures.
{
  const dst = join(out, "quire-third-signature.pdf");
  const sigs = await sign(join(out, "two-signatures.pdf"), dst, rsa.signer, { page: 0, rect: [72, 560, 252, 620] });
  check(sigs.length === 3 && sigs.every((s) => s.integrity === "intact"), "all three signatures intact after adding a third");
  check(!sigs[0].coversWholeFile && !sigs[1].coversWholeFile && sigs[2].coversWholeFile, "only the newest covers the whole file");
  check(pyhanko(dst, pem(rsa.signer.chain[0])).every((s) => s.intact && s.valid), "pyHanko: all three valid");
}

// 4. A certification signature (DocMDP: form filling) on an unsigned document.
{
  const dst = join(out, "quire-certified.pdf");
  const sigs = await sign(join(out, "sample.pdf"), dst, rsa.signer, { page: 0, rect: [360, 700, 540, 760], certify: 2 });
  check(sigs.length === 1 && sigs[0].certified === "form-fill" && sigs[0].integrity === "intact", "certification signature, form filling allowed");
  const py = pyhanko(dst, pem(rsa.signer.chain[0]));
  check(py[0]?.valid && py[0]?.trusted, "pyHanko: certification signature valid");
}

// 5. .p12 round trip, and a legacy OpenSSL .p12.
{
  const p12 = await call<Uint8Array>("exportP12", rsa.pair.privateKey, rsa.signer.chain, "s3cret", "Test Signer RSA");
  const file = join(tmp, "id.p12");
  writeFileSync(file, p12);
  const info = execFileSync("openssl", ["pkcs12", "-in", file, "-passin", "pass:s3cret", "-nokeys", "-clcerts"], { encoding: "utf8" });
  check(info.includes("Test Signer RSA"), "OpenSSL reads the exported .p12");
  const back = await call<{ chain: string[]; key: CryptoKey; keyAlg: "RSA" | "EC" }>("importP12", p12, "s3cret");
  check(back.chain[0] === rsa.signer.chain[0] && back.key.extractable === false, "re-import gives the same certificate and a non-extractable key");
  await call("importP12", p12, "wrong").then(
    () => check(false, "wrong password rejected"),
    (e: Error) => check(e.message === "Wrong password.", "wrong password rejected"),
  );

  const legacy = join(tmp, "legacy.p12");
  execFileSync("openssl", ["pkcs12", "-export", "-legacy", "-inkey", join(out, "key.pem"), "-in", join(out, "cert.pem"), "-passout", "pass:old", "-out", legacy]);
  const imported = await call<{ chain: string[]; key: CryptoKey; keyAlg: "RSA" | "EC"; name: string }>("importP12", new Uint8Array(readFileSync(legacy)), "old");
  check(imported.name === "Ada Binder", "legacy 3DES/RC2-40 .p12 imported");
  const sigs = await sign(join(out, "sample.pdf"), join(out, "quire-signed-legacy-id.pdf"), webCryptoSigner(imported.key, imported.chain, imported.keyAlg), { page: 0, rect: [72, 640, 252, 700] });
  check(sigs[0]?.integrity === "intact" && sigs[0]?.trust === "trusted", "signing with the imported legacy ID works");
}

console.log(failures ? `\n${failures} check(s) failed` : "\nall signing checks passed");
process.exit(failures ? 1 : 0);
