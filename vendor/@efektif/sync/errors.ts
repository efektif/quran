export const SYNC_ERROR_CODES = [
  "already_initialized",
  "bad_request",
  "clock_exhausted",
  "clock_skew",
  "conflict",
  "decrypt_failed",
  "device_revoked",
  "forbidden",
  "insufficient_access",
  "invalid_backup",
  "invalid_input",
  "invalid_mnemonic",
  "invalid_pairing",
  "missing_key",
  "network",
  "not_found",
  "not_initialized",
  "pairing_expired",
  "pairing_used",
  "quota_exceeded",
  "rate_limited",
  "recovery_phrase_required",
  "relay_error",
  "relay_mismatch",
  "relay_rollback",
  "replayed_request",
  "stale_epoch",
  "storage_unavailable",
  "unauthorized",
  "unsupported",
] as const;

export type SyncErrorCode = (typeof SYNC_ERROR_CODES)[number];

/** Every failure this package raises on purpose. Messages never contain keys, phrases or user data. */
export class SyncError extends Error {
  readonly code: SyncErrorCode;
  /** HTTP status when the relay raised it. */
  readonly status: number | undefined;

  constructor(code: SyncErrorCode, message: string, options: { status?: number; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "SyncError";
    this.code = code;
    this.status = options.status;
  }
}
