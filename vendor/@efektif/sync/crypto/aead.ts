import { fromBase64Url, fromUtf8, randomBytes, toBase64Url, utf8, type Bytes } from "../bytes.ts";
import { SyncError } from "../errors.ts";
import { isString, shape } from "../json.ts";

const IV_BYTES = 12;

/** What a ciphertext is bound to. Decrypting with any other value fails. */
export type AeadContext = {
  readonly vaultId: string;
  readonly appId: string;
  readonly epoch: number;
  readonly recordId: string;
  /** Extra binding, e.g. the operation id. */
  readonly purpose?: string;
};

/** AES-256-GCM output, base64url. */
export type SealedBox = { readonly iv: string; readonly ct: string };

export const isSealedBox = shape<SealedBox>({ iv: isString, ct: isString });

function encodeAad(context: AeadContext): Bytes {
  const { vaultId, appId, epoch, recordId, purpose = "" } = context;
  if (!vaultId || !appId || !recordId || !Number.isSafeInteger(epoch) || epoch < 0) {
    throw new SyncError("invalid_input", "Encryption needs a vault, app, epoch and record.");
  }
  // A JSON array keeps field boundaries unambiguous ("ab"+"c" never equals "a"+"bc").
  return utf8(JSON.stringify(["efektif-sync/v1/aead", vaultId, appId, epoch, recordId, purpose]));
}

export async function importAesKey(raw: Bytes): Promise<CryptoKey> {
  if (raw.length !== 32) throw new SyncError("invalid_input", "AES keys must be 32 bytes.");
  return globalThis.crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(key: CryptoKey, plaintext: Bytes, context: AeadContext): Promise<SealedBox> {
  const iv = randomBytes(IV_BYTES);
  const ct = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encodeAad(context), tagLength: 128 },
    key,
    plaintext,
  );
  return { iv: toBase64Url(iv), ct: toBase64Url(new Uint8Array(ct)) };
}

export async function open(key: CryptoKey, box: SealedBox, context: AeadContext): Promise<Bytes> {
  const additionalData = encodeAad(context);
  try {
    const iv = fromBase64Url(box.iv);
    if (iv.length !== IV_BYTES) throw new Error("bad iv");
    const plaintext = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData, tagLength: 128 },
      key,
      fromBase64Url(box.ct),
    );
    return new Uint8Array(plaintext);
  } catch (cause) {
    throw new SyncError("decrypt_failed", "Could not decrypt: wrong key or altered data.", { cause });
  }
}

export const sealJson = (key: CryptoKey, value: unknown, context: AeadContext): Promise<SealedBox> =>
  seal(key, utf8(JSON.stringify(value)), context);

export async function openText(key: CryptoKey, box: SealedBox, context: AeadContext): Promise<string> {
  return fromUtf8(await open(key, box, context));
}
