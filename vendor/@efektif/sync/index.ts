/**
 * Efektif Sync: end-to-end encrypted sync for every Efektif app. No account
 * needed: devices join with a 24-word phrase or a QR code. An Efektif Account
 * can be linked later and only ever holds an encrypted copy of the phrase.
 * Start with `SyncEngine.open`.
 */
export * from "./engine";
export { SYNC_APPS, isSyncAppId, type SyncAppId } from "./apps";
export { SYNC_ERROR_CODES, SyncError, type SyncErrorCode } from "./errors";
export { canonicalJson, type JsonValue } from "./json";
export type { Bytes } from "./bytes";

export {
  generateRecoverySecret,
  mnemonicToSecret,
  normalizeMnemonic,
  secretToMnemonic,
} from "./crypto/mnemonic";
export { WORDLIST } from "./crypto/wordlist";
export * from "./crypto/keys";
export * from "./crypto/aead";
export * from "./crypto/grants";
export * from "./crypto/account-backup";
export * from "./crypto/pairing";

export * from "./conflict/hlc";
export * from "./conflict/lww";
export * from "./conflict/or-set";
export * from "./conflict/append-log";
export * from "./conflict/quran";
export * from "./conflict/versioned";
export type { RecordStates, RecordType, RecordViews, SyncChange } from "./conflict/records";

export type { StorageWrite, SyncStorage } from "./storage/types";
export { MemorySyncStorage } from "./storage/memory";
export { LocalStorageSyncStorage } from "./storage/local-storage";
export { IndexedDbSyncStorage } from "./storage/indexed-db";

export type * from "./transport/types";
export { signRequest, verifyRequest, type RelayRequest, type RelayResponse } from "./transport/signing";
export { HttpRelayTransport, normalizeRelayUrl, type HttpRelayOptions } from "./transport/http";
export { InMemoryRelay, InMemoryRelayTransport, type InMemoryRelayOptions } from "./transport/memory";
