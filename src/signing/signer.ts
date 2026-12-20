// A Signer turns the signed attributes of a CMS signature into a signature value.
// The browser implementation wraps a WebCrypto key; a native smart-card or
// PKCS#11 signer (desktop shell) can implement the same two members later.

export interface Signer {
  chain: string[]; // base64 DER certificates, signer first
  keyAlg: "RSA" | "EC";
  // `tbs` is the DER of the signed attributes. Implementations hash it with
  // SHA-256 themselves (a card would hash, then sign the digest) and return the
  // value CMS expects: PKCS#1 v1.5 bytes for RSA, a DER ECDSA-Sig-Value for EC.
  sign(tbs: Uint8Array): Promise<Uint8Array>;
}

// WebCrypto gives ECDSA signatures as r ‖ s; CMS wants SEQUENCE { INTEGER r, INTEGER s }.
export function ecdsaToDer(raw: Uint8Array): Uint8Array {
  const int = (b: Uint8Array) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    const v = b.subarray(i);
    return v[0] & 0x80 ? [0x02, v.length + 1, 0, ...v] : [0x02, v.length, ...v];
  };
  const half = raw.length / 2;
  const body = [...int(raw.subarray(0, half)), ...int(raw.subarray(half))];
  return Uint8Array.from(body.length < 128 ? [0x30, body.length, ...body] : [0x30, 0x81, body.length, ...body]);
}

export function webCryptoSigner(key: CryptoKey, chain: string[], keyAlg: "RSA" | "EC"): Signer {
  return {
    chain,
    keyAlg,
    async sign(tbs) {
      const data = tbs.slice();
      if (keyAlg === "EC") return ecdsaToDer(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, data)));
      return new Uint8Array(await crypto.subtle.sign({ name: "RSASSA-PKCS1-v1_5" }, key, data));
    },
  };
}
