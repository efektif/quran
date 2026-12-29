import { SyncError } from "../errors.ts";
import { arrayOf, isString, parseJson, type Guard } from "../json.ts";
import type { StorageWrite, SyncStorage } from "./types.ts";

type WebStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const isEntry: Guard<[string, string]> = (value): value is [string, string] =>
  Array.isArray(value) && value.length === 2 && value.every(isString);

/**
 * Keeps the whole store under one key, so every write is a single `setItem`
 * and a batch can never be left half applied.
 *
 * For small data sets only: each write rewrites everything, and browsers cap
 * localStorage at about 5 MB per origin. A write that does not fit fails and
 * keeps the previous state. localStorage gives no flush guarantee and the
 * browser may evict it, so prefer `IndexedDbSyncStorage`. Safe to construct
 * during SSR.
 */
export class LocalStorageSyncStorage implements SyncStorage {
  readonly #key: string;
  readonly #provided: WebStorage | undefined;

  constructor(options: { readonly namespace?: string; readonly storage?: WebStorage } = {}) {
    this.#key = `${options.namespace ?? "efektif-sync"}:state`;
    this.#provided = options.storage;
  }

  /** Looked up per call: missing on a server, and throws when a browser blocks site data. */
  get #storage(): WebStorage {
    try {
      const storage = this.#provided ?? globalThis.localStorage;
      if (storage) return storage;
    } catch (cause) {
      throw new SyncError("storage_unavailable", "Browser storage is blocked.", { cause });
    }
    throw new SyncError("storage_unavailable", "Browser storage is not available here.");
  }

  async get(key: string): Promise<string | null> {
    return this.#read().get(key) ?? null;
  }

  async list(prefix: string): Promise<[string, string][]> {
    return [...this.#read()].filter(([key]) => key.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1));
  }

  async write(writes: readonly StorageWrite[]): Promise<void> {
    const entries = this.#read();
    for (const [key, value] of writes) {
      if (value === null) entries.delete(key);
      else entries.set(key, value);
    }
    try {
      this.#storage.setItem(this.#key, JSON.stringify([...entries]));
    } catch (cause) {
      throw new SyncError("storage_unavailable", "Browser storage is full.", { cause });
    }
  }

  async clear(): Promise<void> {
    this.#storage.removeItem(this.#key);
  }

  /** Damaged data is an error: reading it as empty would overwrite the keys on the next write. */
  #read(): Map<string, string> {
    const text = this.#storage.getItem(this.#key);
    if (text === null) return new Map();
    const corrupt = () => new SyncError("storage_unavailable", "The local sync data is damaged.");
    return new Map(parseJson(text, arrayOf(isEntry), corrupt));
  }
}
