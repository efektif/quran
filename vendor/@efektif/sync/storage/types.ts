/** `null` deletes the key. */
export type StorageWrite = readonly [key: string, value: string | null];

/**
 * Where a device keeps its keys and data. Values are plaintext JSON including
 * private keys, so use a store only this app can read, and open one engine per
 * store: two engines writing the same store overwrite each other.
 */
export interface SyncStorage {
  get(key: string): Promise<string | null>;
  /** All entries whose key starts with `prefix`. */
  list(prefix: string): Promise<ReadonlyArray<readonly [key: string, value: string]>>;
  /** Applies all writes or none, also when the page or process dies during the call. */
  write(writes: readonly StorageWrite[]): Promise<void>;
  clear(): Promise<void>;
}
