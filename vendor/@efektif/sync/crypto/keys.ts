import { randomBytes, sha256, toBase64Url, toHex, utf8, fromBase64Url, type Bytes } from "../bytes.ts";
import type { SyncAppId } from "../apps.ts";
import { SyncError } from "../errors.ts";
import { importAesKey } from "./aead.ts";
import { assertRecoverySecret } from "./mnemonic.ts";

const DOMAIN = "efektif-sync/v1";

/** HKDF-SHA-256. `info` is always prefixed with the protocol domain and version. */
export async function hkdf(
  secret: Bytes,
  info: string,
  options: { salt?: Bytes; length?: number } = {},
): Promise<Bytes> {
  const key = await globalThis.crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const bits = await globalThis.crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: options.salt ?? utf8(DOMAIN),
      info: utf8(`${DOMAIN}/${info}`),
    },
    key,
    (options.length ?? 32) * 8,
  );
  return new Uint8Array(bits);
}

export type RecoveryKeys = {
  /** Public, opaque name of the vault on the relay. */
  readonly vaultId: string;
  /** Opens the recovery root. Never leaves the device. */
  readonly recoveryWrappingKey: CryptoKey;
  /** Shown to the relay to restore a vault; the relay stores only its hash. */
  readonly recoveryAuthKey: string;
};

export async function deriveRecoveryKeys(recoverySecret: Bytes): Promise<RecoveryKeys> {
  assertRecoverySecret(recoverySecret);
  const [vaultId, wrapping, auth] = await Promise.all([
    hkdf(recoverySecret, "recovery/vault-id", { length: 16 }),
    hkdf(recoverySecret, "recovery/wrapping-key"),
    hkdf(recoverySecret, "recovery/auth-key"),
  ]);
  return {
    vaultId: toHex(vaultId),
    recoveryWrappingKey: await importAesKey(wrapping),
    recoveryAuthKey: toBase64Url(auth),
  };
}

export async function recoveryVerifier(recoveryAuthKey: string): Promise<string> {
  return toBase64Url(await sha256(fromBase64Url(recoveryAuthKey)));
}

export const generateVaultKey = (): Bytes => randomBytes(32);

/** Per-app key: holding one says nothing about the vault key or another app's key. */
export const deriveAppKey = (vaultKey: Bytes, epoch: number, appId: SyncAppId): Promise<Bytes> =>
  hkdf(vaultKey, `epoch/${epoch}/app/${appId}`);

/** Known to every device, also app-scoped ones. Encrypts device names. */
export const deriveMemberKey = (vaultKey: Bytes, epoch: number): Promise<Bytes> =>
  hkdf(vaultKey, `epoch/${epoch}/member`);

/** Known to full-access devices only. Certifies the device list against a dishonest relay. */
export const deriveCertKey = (vaultKey: Bytes, epoch: number): Promise<Bytes> =>
  hkdf(vaultKey, `epoch/${epoch}/device-cert`);

export type AppCrypto = {
  readonly content: CryptoKey;
  /** Keyed hash that hides record names from the relay. */
  blindRecordId(type: string, recordId: string): Promise<string>;
};

export async function createAppCrypto(appKey: Bytes): Promise<AppCrypto> {
  const [content, index] = await Promise.all([hkdf(appKey, "content"), hkdf(appKey, "record-index")]);
  const contentKey = await importAesKey(content);
  return {
    content: contentKey,
    async blindRecordId(type, recordId) {
      return toBase64Url((await hmac(index, JSON.stringify([type, recordId]))).slice(0, 16));
    },
  };
}

export async function hmac(key: Bytes, message: string): Promise<Bytes> {
  const imported = await importHmac(key, "sign");
  return new Uint8Array(await globalThis.crypto.subtle.sign("HMAC", imported, utf8(message)));
}

/** Constant-time: WebCrypto does the comparison. */
export async function verifyHmac(key: Bytes, message: string, mac: Bytes): Promise<boolean> {
  return globalThis.crypto.subtle.verify("HMAC", await importHmac(key, "verify"), mac, utf8(message));
}

const importHmac = (key: Bytes, usage: "sign" | "verify") =>
  globalThis.crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, [usage]);

// --- Device keypairs -------------------------------------------------------

const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const;
const ECDH = { name: "ECDH", namedCurve: "P-256" } as const;

export type KeyKind = "signing" | "agreement";

const algorithmOf = (kind: KeyKind) => (kind === "signing" ? ECDSA : ECDH);
const privateUsages = (kind: KeyKind): KeyUsage[] => (kind === "signing" ? ["sign"] : ["deriveBits"]);
const publicUsages = (kind: KeyKind): KeyUsage[] => (kind === "signing" ? ["verify"] : []);

/** ECDSA P-256: signs relay requests. */
export const generateSigningKeyPair = (): Promise<CryptoKeyPair> =>
  globalThis.crypto.subtle.generateKey(ECDSA, true, ["sign", "verify"]);

/** ECDH P-256: receives wrapped keys. */
export const generateAgreementKeyPair = (): Promise<CryptoKeyPair> =>
  globalThis.crypto.subtle.generateKey(ECDH, true, ["deriveBits"]);

export const exportPrivateJwk = (key: CryptoKey): Promise<JsonWebKey> =>
  globalThis.crypto.subtle.exportKey("jwk", key);

export const importPrivateJwk = (jwk: JsonWebKey, kind: KeyKind): Promise<CryptoKey> =>
  globalThis.crypto.subtle.importKey("jwk", jwk, algorithmOf(kind), false, privateUsages(kind));

/** SPKI, base64url. */
export const exportPublicKey = async (key: CryptoKey): Promise<string> =>
  toBase64Url(new Uint8Array(await globalThis.crypto.subtle.exportKey("spki", key)));

export async function importPublicKey(spki: string, kind: KeyKind): Promise<CryptoKey> {
  try {
    return await globalThis.crypto.subtle.importKey(
      "spki",
      fromBase64Url(spki),
      algorithmOf(kind),
      true,
      publicUsages(kind),
    );
  } catch (cause) {
    throw new SyncError("invalid_input", "Invalid public key.", { cause });
  }
}

export async function ecdh(privateKey: CryptoKey, publicKey: CryptoKey): Promise<Bytes> {
  const bits = await globalThis.crypto.subtle.deriveBits({ name: "ECDH", public: publicKey }, privateKey, 256);
  return new Uint8Array(bits);
}

export async function signText(privateKey: CryptoKey, text: string): Promise<string> {
  const signature = await globalThis.crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, utf8(text));
  return toBase64Url(new Uint8Array(signature));
}

export async function verifyText(publicKey: CryptoKey, text: string, signature: string): Promise<boolean> {
  try {
    return await globalThis.crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      fromBase64Url(signature),
      utf8(text),
    );
  } catch {
    return false;
  }
}
