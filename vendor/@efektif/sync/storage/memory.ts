import type { StorageWrite, SyncStorage } from "./types.ts";

export class MemorySyncStorage implements SyncStorage {
  readonly #entries = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.#entries.get(key) ?? null;
  }

  async list(prefix: string): Promise<[string, string][]> {
    return [...this.#entries].filter(([key]) => key.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1));
  }

  async write(writes: readonly StorageWrite[]): Promise<void> {
    for (const [key, value] of writes) {
      if (value === null) this.#entries.delete(key);
      else this.#entries.set(key, value);
    }
  }

  async clear(): Promise<void> {
    this.#entries.clear();
  }
}
