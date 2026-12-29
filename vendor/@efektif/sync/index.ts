/**
 * Efektif Sync: end-to-end encrypted sync for every Efektif app. No account
 * needed: devices join with a 24-word phrase or a QR code. An Efektif Account
 * can be linked later and only ever holds an encrypted copy of the phrase.
 * Start with `SyncEngine.open`.
 */
export * from "./engine.ts";
export * from "./send.ts";
export { SYNC_APPS, isSyncAppId, type SyncAppId } from "./apps.ts";
export { SYNC_ERROR_CODES, SyncError, type SyncErrorCode } from "./errors.ts";
export { canonicalJson, type JsonValue } from "./json.ts";
export type { Bytes } from "./bytes.ts";

export {
  generateRecoverySecret,
  mnemonicToSecret,
  normalizeMnemonic,
  secretToMnemonic,
} from "./crypto/mnemonic.ts";
export { WORDLIST } from "./crypto/wordlist.ts";
export * from "./crypto/keys.ts";
export * from "./crypto/aead.ts";
export * from "./crypto/grants.ts";
export * from "./crypto/account-backup.ts";
export * from "./crypto/pairing.ts";

export * from "./conflict/hlc.ts";
export * from "./conflict/lww.ts";
export * from "./conflict/or-set.ts";
export * from "./conflict/append-log.ts";
export * from "./conflict/quran.ts";
export * from "./conflict/versioned.ts";
export type { RecordStates, RecordType, RecordViews, SyncChange } from "./conflict/records.ts";

export type { StorageWrite, SyncStorage } from "./storage/types.ts";
export { MemorySyncStorage } from "./storage/memory.ts";
export { LocalStorageSyncStorage } from "./storage/local-storage.ts";
export { IndexedDbSyncStorage } from "./storage/indexed-db.ts";

export type * from "./transport/types.ts";
export { signRequest, verifyRequest, type RelayRequest, type RelayResponse } from "./transport/signing.ts";
export { HttpRelayTransport, normalizeRelayUrl, type HttpRelayOptions } from "./transport/http.ts";
export { InMemoryRelay, InMemoryRelayTransport, type InMemoryRelayOptions } from "./transport/memory.ts";
