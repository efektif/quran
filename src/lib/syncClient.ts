import {
  decodePairingInvite,
  HttpRelayTransport,
  IndexedDbSyncStorage,
  LocalStorageSyncStorage,
  normalizeRelayUrl,
  SyncError,
  type SyncStorage,
} from "../../vendor/@efektif/sync";

import { safeLocalStorage } from "./persistedState";
import { parseReviewRecords, REVIEW_STORAGE_KEY } from "./reviewSchedule";
import { STORE_STORAGE_KEY, useQuranStore, type QuranState } from "./store";
import { QuranSync } from "./sync";
import {
  EMPTY_SHADOW,
  effectiveRelayUrl,
  syncSettings,
  useSyncStore,
  type SyncSettingsStore,
  type SyncShadow,
} from "./syncSettings";
import { reviewScheduleStore } from "./useReviewSchedule";

/*
 * Runs one QuranSync in the browser: picks storage and relay, keeps a single
 * tab in charge and decides when to sync.
 */

const LOCK_NAME = "quran-sync";
const STORAGE_NAME = "quran-sync";
const TAP_DELAY_MS = 1_000;
/** Reading moves on every ayah: batch it, the relay keeps every change. */
const READING_DELAY_MS = 20_000;
const POLL_MS = 60_000;

let client: QuranSync | null = null;
let engineStorage: SyncStorage | null = null;
let started: Promise<void> | null = null;

/** The running client. Throws while sync is not ready; screens gate on `phase`. */
export function requireSync(): QuranSync {
  if (client === null) throw new SyncError("not_initialized", "Sync is not running.");
  return client;
}

/** Safe to call again; resolves once `phase` tells what this tab can do. */
export function startSync(): Promise<void> {
  started ??= start().catch(() => useSyncStore.setState({ phase: "failed" }));
  return started;
}

async function start(): Promise<void> {
  if (!globalThis.crypto?.subtle) {
    useSyncStore.setState({ phase: "unsupported" });
    return;
  }
  useSyncStore.setState({ phase: "loading" });
  await takeCharge();
}

/**
 * Two engines on one storage overwrite each other, so one tab holds a lock for
 * as long as it lives. Another tab waits and takes over when that one closes;
 * its taps still sync, because tabs share the store.
 */
function takeCharge(): Promise<void> {
  const { locks } = navigator;
  if (!locks) return boot();
  return new Promise((resolve, reject) => {
    const hold = async () => {
      try {
        await boot();
        resolve();
      } catch (error) {
        reject(error);
        throw error;
      }
      await new Promise(() => {});
    };
    void locks
      .request(LOCK_NAME, { ifAvailable: true }, async (lock) => {
        if (lock !== null) return hold();
        useSyncStore.setState({ phase: "other-tab" });
        resolve();
        void locks.request(LOCK_NAME, hold).catch(() => useSyncStore.setState({ phase: "failed" }));
      })
      .catch(reject);
  });
}

/**
 * Reader data gone but agreement left: comparing them would delete everything everywhere.
 * Checks review storage independently so a fresh or cleared device never wipes the vault.
 */
export function guardBootShadow(
  storage: Pick<Storage, "getItem">,
  settings: SyncSettingsStore,
): void {
  const stored = storage.getItem(STORE_STORAGE_KEY);
  const reviewStored = storage.getItem(REVIEW_STORAGE_KEY);
  if (stored === null) {
    settings.update({ shadow: EMPTY_SHADOW });
    return;
  }
  const patch: Partial<SyncShadow> = {};
  if (!stored.includes('"notes":')) {
    // A tab from before notes existed rewrote the store: restore, never delete.
    patch.notes = null;
  }
  if (reviewStored === null || parseReviewRecords(reviewStored).issue?._tag === "Unreadable") {
    // Fresh or cleared review storage: merge from vault, never wipe it.
    patch.review = null;
  }
  if (Object.keys(patch).length > 0) {
    settings.update({ shadow: { ...settings.get().shadow, ...patch } });
  }
}

async function boot(): Promise<void> {
  syncSettings.reload();
  guardBootShadow(safeLocalStorage, syncSettings);
  await openClient();
  schedule();
}

async function openStorage(): Promise<SyncStorage> {
  const chosen = syncSettings.get().storage;
  if (chosen !== "localstorage") {
    const storage = new IndexedDbSyncStorage({ name: STORAGE_NAME });
    try {
      await storage.get("vault");
      syncSettings.update({ storage: "indexeddb" });
      return storage;
    } catch (error) {
      // The keys are in there: an empty fallback would look like a lost vault.
      if (chosen === "indexeddb" && syncSettings.get().enabled) throw error;
    }
  }
  syncSettings.update({ storage: "localstorage" });
  return new LocalStorageSyncStorage({ namespace: STORAGE_NAME });
}

async function openClient(): Promise<void> {
  const relayUrl = effectiveRelayUrl(syncSettings.get());
  if (relayUrl === null) {
    useSyncStore.setState({ phase: "no-relay", state: null });
    return;
  }
  // First, so a bad address changes nothing.
  const transport = new HttpRelayTransport(relayUrl);
  engineStorage ??= await openStorage();
  const next = await QuranSync.open({
    store: useQuranStore,
    reviewStore: reviewScheduleStore,
    settings: syncSettings,
    transport,
    storage: engineStorage,
    onError: reportSyncError,
  });
  const publish = () => {
    if (client !== next) return;
    const state = next.engine.getState();
    const enabled = state.status !== "uninitialized";
    if (enabled !== syncSettings.get().enabled) {
      syncSettings.update({ enabled, ...(enabled ? {} : { shadow: EMPTY_SHADOW }) });
    }
    useSyncStore.setState({ phase: "ready", state });
  };
  client = next;
  next.engine.subscribe((event) => {
    if (event.type === "state") publish();
  });
  publish();
}

// --- When to sync ------------------------------------------------------------

let running: Promise<void> | null = null;

/** Syncs now. Never throws: the outcome is in `state.lastError`. */
export function syncNow(): Promise<void> {
  if (client?.engine.getState().status !== "ready") return Promise.resolve();
  running ??= client
    .sync()
    .catch(reportSyncError)
    .finally(() => {
      running = null;
    });
  return running;
}

/** Codes only: messages and causes could name what someone reads. */
function reportSyncError(error: unknown): void {
  const code = error instanceof SyncError ? error.code : "unexpected";
  if (code !== "network") console.warn(`Quran sync: ${code}`);
}

function schedule(): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let due = Number.POSITIVE_INFINITY;

  const send = async () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    due = Number.POSITIVE_INFINITY;
    try {
      await client?.flush();
    } catch (error) {
      reportSyncError(error);
      return;
    }
    // Applying a remote change also lands here, with nothing to send.
    if (navigator.onLine && (client?.engine.getState().pendingChanges ?? 0) > 0) await syncNow();
  };

  const queueSend = (delay: number) => {
    if (client?.engine.getState().status !== "ready") return;
    if (Date.now() + delay >= due) return;
    if (timer !== null) clearTimeout(timer);
    due = Date.now() + delay;
    timer = setTimeout(() => void send(), delay);
  };

  useQuranStore.subscribe((state, previous) => {
    const delay = onlyReadingMoved(state, previous) ? READING_DELAY_MS : TAP_DELAY_MS;
    queueSend(delay);
  });

  reviewScheduleStore.subscribe(() => {
    if (!syncSettings.get().categories.review) return;
    queueSend(TAP_DELAY_MS);
  });

  const setOnline = () => {
    useSyncStore.setState({ online: navigator.onLine });
    if (navigator.onLine) void syncNow();
  };
  window.addEventListener("online", setOnline);
  window.addEventListener("offline", setOnline);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void syncNow();
    else void send();
  });
  setInterval(() => {
    if (document.visibilityState === "visible" && navigator.onLine) void syncNow();
  }, POLL_MS);
  setOnline();
}

const onlyReadingMoved = (state: QuranState, previous: QuranState): boolean =>
  (Object.keys(state) as (keyof QuranState)[]).every(
    (key) =>
      state[key] === previous[key] ||
      key === "lastViewed" ||
      key === "readingLog" ||
      key === "khatams",
  );

// --- Relay address -----------------------------------------------------------

/**
 * Switches to another relay address; null goes back to the default. With a
 * vault, the new address must already serve it (a relay that moved), otherwise
 * the old one stays.
 */
export async function changeRelay(input: string | null): Promise<void> {
  const previous = syncSettings.get().relayUrl;
  const relayUrl = input === null ? null : normalizeRelayUrl(input.trim());
  if (relayUrl === previous) return;
  const wasActive = client !== null && client.engine.getState().status !== "uninitialized";
  if (wasActive && effectiveRelayUrl({ ...syncSettings.get(), relayUrl }) === null) {
    throw new SyncError("invalid_input", "An active vault needs a relay.");
  }

  await client?.close();
  client = null;
  try {
    syncSettings.update({ relayUrl });
    await openClient();
    if (wasActive) await requireSync().sync();
  } catch (error) {
    await (client as QuranSync | null)?.close();
    client = null;
    syncSettings.update({ relayUrl: previous });
    await openClient();
    throw error;
  }
}

// --- Pairing codes -----------------------------------------------------------

const CODE_PREFIX = "efektif-sync:";

/**
 * What the QR code holds: a link, so a phone's own camera app can open it. The
 * code sits in the fragment, which browsers never send to a server.
 */
export const pairingLink = (qrPayload: string): string =>
  `${window.location.origin}/sync/#${qrPayload}`;

/** The bare code from a code, a link or a URL fragment; null when there is none. */
export function readPairingCode(text: string): string | null {
  let decoded = text;
  try {
    decoded = decodeURIComponent(text);
  } catch {
    // Not URL-encoded: use it as it is.
  }
  const start = decoded.indexOf(CODE_PREFIX);
  return start === -1 ? null : decoded.slice(start).trim();
}

/** The relay a code belongs to, when it is not the one in use here. */
export function foreignRelay(code: string): string | null {
  const { relayUrl } = decodePairingInvite(code);
  return relayUrl === effectiveRelayUrl(syncSettings.get()) ? null : relayUrl;
}
