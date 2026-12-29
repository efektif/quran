import { SyncError } from "../errors.ts";
import type { StorageWrite, SyncStorage } from "./types.ts";

const STORE = "entries";

/** The default choice in browsers: large, and writes are real transactions. */
export class IndexedDbSyncStorage implements SyncStorage {
  readonly #name: string;
  readonly #factory: IDBFactory | undefined;
  #database: Promise<IDBDatabase> | undefined;

  constructor(options: { readonly name?: string; readonly factory?: IDBFactory } = {}) {
    this.#name = options.name ?? "efektif-sync";
    this.#factory = options.factory;
  }

  get(key: string): Promise<string | null> {
    return this.#run("readonly", (store) => {
      const request: IDBRequest<string | undefined> = store.get(key);
      return () => request.result ?? null;
    });
  }

  list(prefix: string): Promise<[string, string][]> {
    return this.#run("readonly", (store) => {
      const found: [string, string][] = [];
      const request = store.openCursor(IDBKeyRange.lowerBound(prefix));
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor === null || !String(cursor.key).startsWith(prefix)) return;
        found.push([String(cursor.key), cursor.value as string]);
        cursor.continue();
      };
      return () => found;
    });
  }

  write(writes: readonly StorageWrite[]): Promise<void> {
    return this.#run("readwrite", (store) => {
      for (const [key, value] of writes) {
        if (value === null) store.delete(key);
        else store.put(value, key);
      }
      return () => undefined;
    });
  }

  clear(): Promise<void> {
    return this.#run("readwrite", (store) => {
      store.clear();
      return () => undefined;
    });
  }

  async close(): Promise<void> {
    const database = this.#database;
    this.#database = undefined;
    (await database)?.close();
  }

  /** Resolves once the transaction has committed, not when its requests succeed. */
  async #run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => () => T): Promise<T> {
    const database = await this.#open();
    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const fail = () =>
        reject(new SyncError("storage_unavailable", "Browser storage failed.", { cause: transaction.error }));
      transaction.onabort = fail;
      transaction.onerror = fail;
      const result = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(result());
    });
  }

  #open(): Promise<IDBDatabase> {
    this.#database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const factory = this.#factory ?? globalThis.indexedDB;
      if (!factory) throw new SyncError("storage_unavailable", "IndexedDB is not available here.");
      const request = factory.open(this.#name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onerror = () =>
        reject(new SyncError("storage_unavailable", "Browser storage is blocked.", { cause: request.error }));
      request.onsuccess = () => {
        const database = request.result;
        // Reopen on next use when the browser or another tab closes it.
        const forget = () => {
          database.close();
          this.#database = undefined;
        };
        database.onversionchange = forget;
        database.onclose = forget;
        resolve(database);
      };
    }).catch((error: unknown) => {
      this.#database = undefined;
      throw error;
    });
    return this.#database;
  }
}
