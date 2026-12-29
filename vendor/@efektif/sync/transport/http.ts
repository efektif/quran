import { SyncError } from "../errors.ts";
import { RelayClient } from "./client.ts";
import type { RelayRequest, RelayResponse } from "./signing.ts";

export type HttpRelayOptions = {
  readonly fetch?: typeof fetch;
  /** Attempts per request, first one included. */
  readonly maxAttempts?: number;
  readonly timeoutMs?: number;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
};

const RETRYABLE = new Set([408, 425, 429, 502, 503, 504]);
const MAX_DELAY_MS = 30_000;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** HTTPS only (plain HTTP on this machine for development), nothing hidden in the URL. */
export function normalizeRelayUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new SyncError("invalid_input", "The relay address is not a valid URL.");
  }
  const secure = url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK.has(url.hostname));
  if (!secure) throw new SyncError("invalid_input", "The relay address must use https://.");
  if (url.username || url.password || url.search || url.hash) {
    throw new SyncError("invalid_input", "The relay address cannot contain credentials, a query or a fragment.");
  }
  return url.origin + url.pathname.replace(/\/+$/, "");
}

export class HttpRelayTransport extends RelayClient {
  readonly relayUrl: string;
  readonly #fetch: typeof fetch;
  readonly #maxAttempts: number;
  readonly #timeoutMs: number;
  readonly #sleep: (ms: number) => Promise<void>;

  constructor(relayUrl: string, options: HttpRelayOptions = {}) {
    super(options.now ?? Date.now);
    this.relayUrl = normalizeRelayUrl(relayUrl);
    // Unbound, browsers throw "Illegal invocation".
    this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.#maxAttempts = Math.max(1, options.maxAttempts ?? 4);
    this.#timeoutMs = options.timeoutMs ?? 20_000;
    this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** Retrying writes is safe: the relay treats a repeated request as already done. */
  protected async deliver(build: () => Promise<RelayRequest>): Promise<RelayResponse> {
    for (let attempt = 1; ; attempt += 1) {
      const request = await build();
      const last = attempt >= this.#maxAttempts;
      let retryAfter: string | null = null;
      try {
        const response = await this.#fetch(this.relayUrl + request.path, {
          method: request.method,
          headers: request.headers,
          ...(request.body === "" ? {} : { body: request.body }),
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(this.#timeoutMs),
        });
        if (last || !RETRYABLE.has(response.status)) {
          return { status: response.status, body: await response.text() };
        }
        retryAfter = response.headers.get("retry-after");
      } catch (cause) {
        if (last) throw new SyncError("network", "Could not reach the relay.", { cause });
      }
      await this.#sleep(retryDelay(attempt, retryAfter));
    }
  }
}

function retryDelay(attempt: number, retryAfter: string | null): number {
  const seconds = Number(retryAfter ?? Number.NaN);
  if (seconds >= 0) return Math.min(seconds * 1000, MAX_DELAY_MS);
  // Full jitter, so many devices do not come back at the same moment.
  return Math.random() * Math.min(500 * 2 ** attempt, MAX_DELAY_MS);
}
