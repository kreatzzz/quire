// Legacy PKCS#12 decryption that WebCrypto lacks: the PKCS#12 key derivation
// (RFC 7292 appendix B), Triple DES and RC2 in CBC mode. Many .p12/.pfx files
// exported by older OpenSSL, Windows and macOS use 3DES for the key and RC2-40
// for the certificates. Decryption only, and only loaded when importing an ID.

// ---------- PKCS#12 KDF ----------

// Password as a BMPString with a trailing NUL, as PKCS#12 wants it.
export function bmpPassword(pw: string): Uint8Array {
  const out = new Uint8Array((pw.length + 1) * 2);
  for (let i = 0; i < pw.length; i++) {
    out[i * 2] = pw.charCodeAt(i) >> 8;
    out[i * 2 + 1] = pw.charCodeAt(i) & 0xff;
  }
  return out;
}

const repeatTo = (src: Uint8Array, len: number) => {
  const out = new Uint8Array(len);
  for (let i = 0; i < len && src.length; i++) out[i] = src[i % src.length];
  return out;
};

// id 1 = key, 2 = IV, 3 = MAC key.
export async function pkcs12Kdf(hash: "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512", password: Uint8Array, salt: Uint8Array, iterations: number, id: 1 | 2 | 3, n: number): Promise<Uint8Array> {
  const u = { "SHA-1": 20, "SHA-256": 32, "SHA-384": 48, "SHA-512": 64 }[hash];
  const v = hash === "SHA-384" || hash === "SHA-512" ? 128 : 64;
  const D = new Uint8Array(v).fill(id);
  const S = repeatTo(salt, v * Math.ceil(salt.length / v));
  const P = repeatTo(password, v * Math.ceil(password.length / v));
  const I = new Uint8Array(S.length + P.length);
  I.set(S);
  I.set(P, S.length);
  const out = new Uint8Array(n);
  for (let off = 0; off < n; off += u) {
    let A = new Uint8Array(D.length + I.length);
    A.set(D);
    A.set(I, D.length);
    for (let r = 0; r < iterations; r++) A = new Uint8Array(await crypto.subtle.digest(hash, A));
    out.set(A.subarray(0, Math.min(u, n - off)), off);
    const B = repeatTo(A, v);
    for (let j = 0; j < I.length; j += v) {
      let carry = 1;
      for (let k = v - 1; k >= 0; k--) {
        const sum = I[j + k] + B[k] + carry;
        I[j + k] = sum & 0xff;
        carry = sum >> 8;
      }
    }
  }
  return out;
}

// ---------- DES ----------

const IP = [58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4, 62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8, 57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3, 61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7];
const FP = [40, 8, 48, 16, 56, 24, 64, 32, 39, 7, 47, 15, 55, 23, 63, 31, 38, 6, 46, 14, 54, 22, 62, 30, 37, 5, 45, 13, 53, 21, 61, 29, 36, 4, 44, 12, 52, 20, 60, 28, 35, 3, 43, 11, 51, 19, 59, 27, 34, 2, 42, 10, 50, 18, 58, 26, 33, 1, 41, 9, 49, 17, 57, 25];
const E = [32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11, 12, 13, 12, 13, 14, 15, 16, 17, 16, 17, 18, 19, 20, 21, 20, 21, 22, 23, 24, 25, 24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1];
const P = [16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10, 2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25];
const PC1 = [57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36, 63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4];
const PC2 = [14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4, 26, 8, 16, 7, 27, 20, 13, 2, 41, 52, 31, 37, 47, 55, 30, 40, 51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32];
const SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
const SBOX = [
  "14 4 13 1 2 15 11 8 3 10 6 12 5 9 0 7 0 15 7 4 14 2 13 1 10 6 12 11 9 5 3 8 4 1 14 8 13 6 2 11 15 12 9 7 3 10 5 0 15 12 8 2 4 9 1 7 5 11 3 14 10 0 6 13",
  "15 1 8 14 6 11 3 4 9 7 2 13 12 0 5 10 3 13 4 7 15 2 8 14 12 0 1 10 6 9 11 5 0 14 7 11 10 4 13 1 5 8 12 6 9 3 2 15 13 8 10 1 3 15 4 2 11 6 7 12 0 5 14 9",
  "10 0 9 14 6 3 15 5 1 13 12 7 11 4 2 8 13 7 0 9 3 4 6 10 2 8 5 14 12 11 15 1 13 6 4 9 8 15 3 0 11 1 2 12 5 10 14 7 1 10 13 0 6 9 8 7 4 15 14 3 11 5 2 12",
  "7 13 14 3 0 6 9 10 1 2 8 5 11 12 4 15 13 8 11 5 6 15 0 3 4 7 2 12 1 10 14 9 10 6 9 0 12 11 7 13 15 1 3 14 5 2 8 4 3 15 0 6 10 1 13 8 9 4 5 11 12 7 2 14",
  "2 12 4 1 7 10 11 6 8 5 3 15 13 0 14 9 14 11 2 12 4 7 13 1 5 0 15 10 3 9 8 6 4 2 1 11 10 13 7 8 15 9 12 5 6 3 0 14 11 8 12 7 1 14 2 13 6 15 0 9 10 4 5 3",
  "12 1 10 15 9 2 6 8 0 13 3 4 14 7 5 11 10 15 4 2 7 12 9 5 6 1 13 14 0 11 3 8 9 14 15 5 2 8 12 3 7 0 4 10 1 13 11 6 4 3 2 12 9 5 15 10 11 14 1 7 6 0 8 13",
  "4 11 2 14 15 0 8 13 3 12 9 7 5 10 6 1 13 0 11 7 4 9 1 10 14 3 5 12 2 15 8 6 1 4 11 13 12 3 7 14 10 15 6 8 0 5 9 2 6 11 13 8 1 4 10 7 9 5 0 15 14 2 3 12",
  "13 2 8 4 6 15 11 1 10 9 3 14 5 0 12 7 1 15 13 8 10 3 7 4 12 5 6 11 0 14 9 2 7 11 4 1 9 12 14 2 0 6 10 13 15 3 5 8 2 1 14 7 4 10 8 13 15 12 9 0 3 5 6 11",
].map((s) => s.split(" ").map(Number));

// Bits are kept one per array slot, most significant first: slow but obviously correct.
const bits = (b: Uint8Array) => Array.from({ length: b.length * 8 }, (_, i) => (b[i >> 3] >> (7 - (i & 7))) & 1);
const permute = (src: number[], table: number[]) => table.map((t) => src[t - 1]);

function desSubkeys(key: Uint8Array): number[][] {
  const k = permute(bits(key), PC1);
  let c = k.slice(0, 28);
  let d = k.slice(28);
  return SHIFTS.map((s) => {
    c = [...c.slice(s), ...c.slice(0, s)];
    d = [...d.slice(s), ...d.slice(0, s)];
    return permute([...c, ...d], PC2);
  });
}

function desBlock(block: number[], keys: number[][]): number[] {
  const x = permute(block, IP);
  let l = x.slice(0, 32);
  let r = x.slice(32);
  for (const k of keys) {
    const e = permute(r, E).map((b, i) => b ^ k[i]);
    const s: number[] = [];
    for (let j = 0; j < 8; j++) {
      const b = e.slice(j * 6, j * 6 + 6);
      const v = SBOX[j][((b[0] << 1) | b[5]) * 16 + ((b[1] << 3) | (b[2] << 2) | (b[3] << 1) | b[4])];
      s.push((v >> 3) & 1, (v >> 2) & 1, (v >> 1) & 1, v & 1);
    }
    const f = permute(s, P);
    [l, r] = [r, l.map((b, i) => b ^ f[i])];
  }
  return permute([...r, ...l], FP);
}

const toBytes = (b: number[]) => Uint8Array.from({ length: b.length / 8 }, (_, i) => b.slice(i * 8, i * 8 + 8).reduce((n, x) => (n << 1) | x, 0));

function unpad(out: Uint8Array): Uint8Array {
  const n = out[out.length - 1];
  if (n < 1 || n > 8 || out.subarray(out.length - n).some((x) => x !== n)) throw new Error("bad padding");
  return out.subarray(0, out.length - n);
}

// 3DES (EDE) CBC decryption with PKCS#7 padding. A 16-byte key means K1 K2 K1.
export function des3Decrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  const k1 = desSubkeys(key.subarray(0, 8));
  const k2 = desSubkeys(key.subarray(8, 16));
  const k3 = key.length >= 24 ? desSubkeys(key.subarray(16, 24)) : k1;
  const [d1, d2, d3] = [[...k3].reverse(), k2, [...k1].reverse()];
  const out = new Uint8Array(data.length);
  let prev = iv;
  for (let i = 0; i + 8 <= data.length; i += 8) {
    const c = data.subarray(i, i + 8);
    const p = toBytes(desBlock(desBlock(desBlock(bits(c), d1), d2), d3));
    for (let j = 0; j < 8; j++) out[i + j] = p[j] ^ prev[j];
    prev = c;
  }
  return unpad(out);
}

// ---------- RC2 (RFC 2268) ----------

// RFC 2268 section 2: the digits of pi, as a permutation of 0..255.
const PITABLE = Uint8Array.from(
  (
    "d978f9c419ddb5ed28e9fd794aa0d89dc67e37832b76538e624c6488448bfba2" +
    "179a59f587b34f1361456d8d09817d32bd8f40eb86b77b0bf09521225c6b4e82" +
    "54d66593ce60b21c7356c014a78cf1dc1275ca1f3bbee4d1423dd430a33cb626" +
    "6fbf0eda4669075727f21d9bbc944303f811c7f690ef3ee706c3d52fc8661ed7" +
    "08e8eade8052eef784aa72ac354d6a2a961ad2715a1549744b9fd05e0418a4ec" +
    "c2e0416e0f51cbcc2491af50a1f47039997c3a8523b8b47afc02365b25559731" +
    "2d5dfa98e38a92ae05df2910676cbac9d300e6cfe19ea82c6316013f58e289a9" +
    "0d38341bab33ffb0bb480c5fb9b1cd2ec5f3db47e5a59c770aa62068fe7fc1ad"
  )
    .match(/../g)!
    .map((h) => parseInt(h, 16)),
);

function rc2Keys(key: Uint8Array, effectiveBits: number): Uint16Array {
  const L = new Uint8Array(128);
  L.set(key);
  const T = key.length;
  for (let i = T; i < 128; i++) L[i] = PITABLE[(L[i - 1] + L[i - T]) & 255];
  const T8 = (effectiveBits + 7) >> 3;
  const TM = 255 >> (8 * T8 - effectiveBits);
  L[128 - T8] = PITABLE[L[128 - T8] & TM];
  for (let i = 127 - T8; i >= 0; i--) L[i] = PITABLE[L[i + 1] ^ L[i + T8]];
  const K = new Uint16Array(64);
  for (let i = 0; i < 64; i++) K[i] = L[2 * i] | (L[2 * i + 1] << 8);
  return K;
}

function rc2DecryptBlock(K: Uint16Array, b: Uint8Array): Uint8Array {
  const R = [0, 1, 2, 3].map((i) => b[2 * i] | (b[2 * i + 1] << 8));
  const S = [1, 2, 3, 5];
  let j = 63;
  const mix = () => {
    for (let i = 3; i >= 0; i--) {
      R[i] = ((R[i] >> S[i]) | (R[i] << (16 - S[i]))) & 0xffff;
      R[i] = (R[i] - K[j--] - (R[(i + 3) & 3] & R[(i + 2) & 3]) - (~R[(i + 3) & 3] & R[(i + 1) & 3])) & 0xffff;
    }
  };
  const mash = () => {
    for (let i = 3; i >= 0; i--) R[i] = (R[i] - K[R[(i + 3) & 3] & 63]) & 0xffff;
  };
  for (let r = 0; r < 5; r++) mix();
  mash();
  for (let r = 0; r < 6; r++) mix();
  mash();
  for (let r = 0; r < 5; r++) mix();
  return Uint8Array.from(R.flatMap((w) => [w & 0xff, w >> 8]));
}

export function rc2Decrypt(key: Uint8Array, effectiveBits: number, iv: Uint8Array, data: Uint8Array): Uint8Array {
  const K = rc2Keys(key, effectiveBits);
  const out = new Uint8Array(data.length);
  let prev = iv;
  for (let i = 0; i + 8 <= data.length; i += 8) {
    const c = data.subarray(i, i + 8);
    const p = rc2DecryptBlock(K, c);
    for (let k = 0; k < 8; k++) out[i + k] = p[k] ^ prev[k];
    prev = c;
  }
  return unpad(out);
}
