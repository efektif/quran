import { randomBytes, sha256, type Bytes } from "../bytes.ts";
import { SyncError } from "../errors.ts";
import { WORDLIST } from "./wordlist.ts";

export const RECOVERY_SECRET_BYTES = 32;
export const MNEMONIC_WORDS = 24;

const WORD_INDEX: ReadonlyMap<string, number> = new Map(WORDLIST.map((word, index) => [word, index]));

export const generateRecoverySecret = (): Bytes => randomBytes(RECOVERY_SECRET_BYTES);

/** Lowercases and collapses any whitespace, so a phrase pasted from a note still works. */
export function normalizeMnemonic(phrase: string): string {
  return phrase.normalize("NFKD").trim().toLowerCase().split(/\s+/u).join(" ");
}

/** 256 bits of secret + 8 bits of SHA-256 checksum = 24 words of 11 bits (BIP-39 encoding). */
export async function secretToMnemonic(secret: Bytes): Promise<string> {
  assertRecoverySecret(secret);
  const checksum = (await sha256(secret))[0] ?? 0;
  const words: string[] = [];
  let buffer = 0;
  let bits = 0;
  for (const byte of [...secret, checksum]) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    if (bits >= 11) {
      bits -= 11;
      words.push(WORDLIST[buffer >>> bits] ?? "");
      buffer &= (1 << bits) - 1;
    }
  }
  return words.join(" ");
}

/**
 * Recovers the raw 256-bit secret: Efektif consumes the BIP-39 entropy itself,
 * not the PBKDF2 wallet seed. Wallets and other BIP-39 software still accept
 * these words, so a recovery phrase must never be reused with another service.
 */
export async function mnemonicToSecret(phrase: string): Promise<Bytes> {
  const words = normalizeMnemonic(phrase).split(" ");
  if (words.length !== MNEMONIC_WORDS) {
    throw new SyncError("invalid_mnemonic", `A recovery phrase has ${MNEMONIC_WORDS} words.`);
  }
  const bytes = new Uint8Array(RECOVERY_SECRET_BYTES + 1);
  let buffer = 0;
  let bits = 0;
  let offset = 0;
  words.forEach((word, position) => {
    const index = WORD_INDEX.get(word);
    if (index === undefined) {
      // The position is enough to fix a typo; the word itself stays out of logs.
      throw new SyncError("invalid_mnemonic", `Word ${position + 1} is not a recovery word.`);
    }
    buffer = (buffer << 11) | index;
    bits += 11;
    while (bits >= 8) {
      bits -= 8;
      bytes[offset++] = buffer >>> bits;
      buffer &= (1 << bits) - 1;
    }
  });
  const secret = bytes.slice(0, RECOVERY_SECRET_BYTES);
  if ((await sha256(secret))[0] !== bytes[RECOVERY_SECRET_BYTES]) {
    throw new SyncError("invalid_mnemonic", "The recovery phrase has a wrong or misplaced word.");
  }
  return secret;
}

export function assertRecoverySecret(secret: Uint8Array): void {
  if (secret.length !== RECOVERY_SECRET_BYTES) {
    throw new SyncError("invalid_input", "The recovery secret must be 32 bytes.");
  }
}
