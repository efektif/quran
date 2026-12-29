import { fromBase64Url, randomBytes, toBase64Url, utf8, type Bytes } from "../bytes.ts";
import { SyncError } from "../errors.ts";
import { canonicalJson, isCount, isString, literal, shape, type Guard } from "../json.ts";
import { importAesKey, isSealedBox, open, seal, type SealedBox } from "./aead.ts";
import { deriveRecoveryKeys, hkdf } from "./keys.ts";
import { assertRecoverySecret } from "./mnemonic.ts";

export const PBKDF2_ITERATIONS = 600_000;
/** Upper bound so a hostile envelope cannot freeze the device. */
const MAX_PBKDF2_ITERATIONS = 10_000_000;
export const MIN_PASSPHRASE_LENGTH = 12;

export type BackupSecret =
  | { readonly kind: "passphrase"; readonly passphrase: string }
  /** 32-byte output of the WebAuthn PRF extension. */
  | { readonly kind: "prfKey"; readonly prfKey: Bytes };

type BackupKdf =
  | { readonly name: "PBKDF2-SHA-256"; readonly iterations: number; readonly salt: string }
  | { readonly name: "HKDF-SHA-256"; readonly salt: string };

/** Safe to store on Efektif Auth: useless without the passphrase or passkey. */
export type EncryptedAccountBackup = {
  readonly type: "efektif-sync-account-backup";
  readonly version: 1;
  readonly vaultId: string;
  readonly kdf: BackupKdf;
  readonly cipher: "AES-256-GCM";
  readonly box: SealedBox;
};

const isPbkdf2 = shape<Extract<BackupKdf, { name: "PBKDF2-SHA-256" }>>({
  name: literal("PBKDF2-SHA-256"),
  iterations: isCount,
  salt: isString,
});
const isHkdf = shape<Extract<BackupKdf, { name: "HKDF-SHA-256" }>>({
  name: literal("HKDF-SHA-256"),
  salt: isString,
});
const isKdf: Guard<BackupKdf> = (value): value is BackupKdf => isPbkdf2(value) || isHkdf(value);

export const isEncryptedAccountBackup = shape<EncryptedAccountBackup>({
  type: literal("efektif-sync-account-backup"),
  version: literal(1),
  vaultId: isString,
  kdf: isKdf,
  cipher: literal("AES-256-GCM"),
  box: isSealedBox,
});

export async function createEncryptedAccountBackup(
  recoverySecret: Bytes,
  secret: BackupSecret,
): Promise<EncryptedAccountBackup> {
  assertRecoverySecret(recoverySecret);
  if (secret.kind === "passphrase" && normalizePassphrase(secret.passphrase).length < MIN_PASSPHRASE_LENGTH) {
    throw new SyncError("invalid_input", `Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
  const { vaultId } = await deriveRecoveryKeys(recoverySecret);
  const salt = toBase64Url(randomBytes(32));
  const kdf: BackupKdf =
    secret.kind === "passphrase"
      ? { name: "PBKDF2-SHA-256", iterations: PBKDF2_ITERATIONS, salt }
      : { name: "HKDF-SHA-256", salt };
  const key = await deriveBackupKey(secret, kdf);
  const box = await seal(key, recoverySecret, backupContext(vaultId, kdf));
  return { type: "efektif-sync-account-backup", version: 1, vaultId, kdf, cipher: "AES-256-GCM", box };
}

export async function restoreFromEncryptedAccountBackup(
  envelope: EncryptedAccountBackup,
  secret: BackupSecret,
): Promise<Bytes> {
  if (!isEncryptedAccountBackup(envelope)) {
    throw new SyncError("invalid_backup", "This is not an Efektif Sync backup.");
  }
  const key = await deriveBackupKey(secret, envelope.kdf);
  const recoverySecret = await open(key, envelope.box, backupContext(envelope.vaultId, envelope.kdf));
  assertRecoverySecret(recoverySecret);
  if ((await deriveRecoveryKeys(recoverySecret)).vaultId !== envelope.vaultId) {
    throw new SyncError("invalid_backup", "The backup belongs to another vault.");
  }
  return recoverySecret;
}

const normalizePassphrase = (passphrase: string) => passphrase.normalize("NFKC").trim();

/** The KDF parameters are authenticated, so the server cannot weaken them. */
const backupContext = (vaultId: string, kdf: BackupKdf) => ({
  vaultId,
  appId: "suite",
  epoch: 0,
  recordId: "account-backup",
  purpose: canonicalJson(kdf),
});

async function deriveBackupKey(secret: BackupSecret, kdf: BackupKdf): Promise<CryptoKey> {
  if (secret.kind === "passphrase" && kdf.name === "PBKDF2-SHA-256") {
    if (kdf.iterations < PBKDF2_ITERATIONS || kdf.iterations > MAX_PBKDF2_ITERATIONS) {
      throw new SyncError("invalid_backup", "The backup uses unsafe key settings.");
    }
    const material = await globalThis.crypto.subtle.importKey(
      "raw",
      utf8(normalizePassphrase(secret.passphrase)),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = await globalThis.crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: fromBase64Url(kdf.salt), iterations: kdf.iterations },
      material,
      256,
    );
    return importAesKey(new Uint8Array(bits));
  }
  if (secret.kind === "prfKey" && kdf.name === "HKDF-SHA-256") {
    if (secret.prfKey.length !== 32) throw new SyncError("invalid_input", "The passkey PRF key must be 32 bytes.");
    return importAesKey(await hkdf(secret.prfKey, "account-backup/prf", { salt: fromBase64Url(kdf.salt) }));
  }
  throw new SyncError(
    "invalid_backup",
    kdf.name === "PBKDF2-SHA-256" ? "This backup needs its passphrase." : "This backup needs its passkey.",
  );
}
