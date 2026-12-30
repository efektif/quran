import type { SyncState } from "../../vendor/@efektif/sync/engine";
import {
  arrayOf,
  isCount,
  isJson,
  isObject,
  isString,
  literal,
  nullable,
  recordOf,
  shape,
  type JsonValue,
} from "../../vendor/@efektif/sync/json";
import { create } from "zustand";

import { isKhatams, type Khatams } from "./khatam";
import { isKhatamPlan, type KhatamPlan } from "./khatamPlanner";
import type { AyahNote, Notes } from "./notes";
import { safeLocalStorage } from "./persistedState";
import { isReviewRecords, type ReviewRecords } from "./reviewSchedule";
import type { LastViewed } from "./store";

/*
 * The light half of sync: what the header and the hydrator may load on every
 * page. The engine and its crypto live behind syncClient.ts.
 */

export const SYNC_CATEGORIES = ["bookmarks", "progress", "settings", "notes", "review"] as const;
export type SyncCategory = (typeof SYNC_CATEGORIES)[number];

/**
 * What the store held when it last agreed with the sync engine, per category.
 * The difference with the store now is what this device still has to send, also
 * after a restart. Null means "never agreed": merge first, so nothing is lost.
 */
export interface SyncShadow {
  /** "surah:ayah" → when it was saved. */
  bookmarks: Record<string, number> | null;
  progress: {
    lastViewed: LastViewed | null;
    khatams: Khatams;
    /** Absent in agreements saved before the planner existed. */
    plan?: KhatamPlan | null;
  } | null;
  settings: Record<string, JsonValue> | null;
  /** `tags` are "surah:ayah tag" pairs. */
  notes: { notes: Notes; tags: string[] } | null;
  /** "surah:ayah" → active review entry or tombstone. */
  review: ReviewRecords | null;
}

export interface SyncSettings {
  /** This device is part of a vault: load the engine on start. */
  enabled: boolean;
  /** Set by the reader; null uses the default relay. */
  relayUrl: string | null;
  /** Where the engine keeps its keys. Fixed while enabled, or they would seem lost. */
  storage: "indexeddb" | "localstorage" | null;
  categories: Record<SyncCategory, boolean>;
  shadow: SyncShadow;
}

export const EMPTY_SHADOW: SyncShadow = {
  bookmarks: null,
  progress: null,
  settings: null,
  notes: null,
  review: null,
};

const DEFAULTS: SyncSettings = {
  enabled: false,
  relayUrl: null,
  storage: null,
  // Notes and review schedule are personal: they leave the device only when the reader says so.
  categories: { bookmarks: true, progress: true, settings: true, notes: false, review: false },
  shadow: EMPTY_SHADOW,
};

/** Public build-time default. Empty: the reader has to enter a relay address. */
export const DEFAULT_RELAY_URL = process.env.NEXT_PUBLIC_SYNC_RELAY_URL?.trim() || null;

export const effectiveRelayUrl = (settings: SyncSettings): string | null =>
  settings.relayUrl ?? DEFAULT_RELAY_URL;

const isFlag = literal(true, false);
const isLastViewed = shape<LastViewed>({
  surahNumber: isCount,
  ayahNumber: isCount,
  timestamp: isCount,
});

const VALIDATORS: { [K in keyof SyncSettings]: (value: unknown) => value is SyncSettings[K] } = {
  enabled: isFlag,
  relayUrl: nullable(isString),
  storage: nullable(literal("indexeddb", "localstorage")),
  categories: shape<SyncSettings["categories"]>({
    bookmarks: isFlag,
    progress: isFlag,
    settings: isFlag,
    notes: isFlag,
    review: isFlag,
  }),
  shadow: shape<SyncShadow>({
    bookmarks: nullable(recordOf(isCount)),
    progress: nullable(
      shape<NonNullable<SyncShadow["progress"]>>({
        lastViewed: nullable(isLastViewed),
        khatams: isKhatams,
        plan: (value): value is KhatamPlan | null | undefined =>
          value === undefined || value === null || isKhatamPlan(value),
      }),
    ),
    settings: nullable(recordOf(isJson)),
    notes: nullable(
      shape<NonNullable<SyncShadow["notes"]>>({
        notes: recordOf(shape<AyahNote>({ text: isString, updatedAt: isCount })),
        tags: arrayOf(isString),
      }),
    ),
    review: nullable(isReviewRecords),
  }),
};

function readSettings(text: string | null): SyncSettings {
  let stored: unknown;
  try {
    stored = JSON.parse(text ?? "{}");
  } catch {
    return DEFAULTS;
  }
  if (!isObject(stored)) return DEFAULTS;
  // Saved before a category existed: add it without resetting the others.
  const { categories, shadow } = stored;
  const migrated = {
    ...stored,
    ...(isObject(categories) && { categories: { ...DEFAULTS.categories, ...categories } }),
    ...(isObject(shadow) && { shadow: { ...EMPTY_SHADOW, ...shadow } }),
  };
  const valid = Object.entries(migrated).filter(([key, value]) =>
    VALIDATORS[key as keyof SyncSettings]?.(value),
  );
  return { ...DEFAULTS, ...Object.fromEntries(valid) };
}

export interface SyncSettingsStore {
  get(): SyncSettings;
  update(patch: Partial<SyncSettings>): void;
  /** Picks up what another tab wrote. */
  reload(): void;
  subscribe(listener: () => void): () => void;
}

export const SETTINGS_KEY = "quran-sync";

export function createSyncSettings(
  storage: Pick<Storage, "getItem" | "setItem"> = safeLocalStorage,
): SyncSettingsStore {
  let current: SyncSettings | null = null;
  const listeners = new Set<() => void>();
  const notify = () => {
    listeners.forEach((listener) => listener());
  };
  const get = () => (current ??= readSettings(storage.getItem(SETTINGS_KEY)));
  return {
    get,
    update(patch) {
      current = { ...get(), ...patch };
      storage.setItem(SETTINGS_KEY, JSON.stringify(current));
      notify();
    },
    reload() {
      current = null;
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const syncSettings = createSyncSettings();

export type SyncPhase =
  | "idle"
  | "loading"
  /** No relay address yet: everything stays on this device. */
  | "no-relay"
  /** Another tab runs the engine. */
  | "other-tab"
  | "unsupported"
  | "failed"
  | "ready";

export interface SyncStatusStore {
  phase: SyncPhase;
  state: SyncState | null;
  online: boolean;
  /** In memory only, until the reader confirms it is written down. */
  recoveryPhrase: string | null;
}

export const useSyncStore = create<SyncStatusStore>(() => ({
  phase: "idle",
  state: null,
  online: true,
  recoveryPhrase: null,
}));

/** One line for badges. Null while this device does not sync. */
export function syncLabel({ phase, state, online }: SyncStatusStore): string | null {
  if (phase === "other-tab") return "Aktif di tab lain";
  if (phase !== "ready" || state === null || state.status === "uninitialized") return null;
  if (state.status === "revoked") return "Akses dicabut";
  if (state.syncing) return "Menyinkronkan…";
  if (!online || state.lastError === "network") return "Luring";
  if (state.lastError !== null) return "Gagal sinkron";
  if (state.pendingChanges > 0 || state.lastSyncedAt === null) return "Menunggu sinkron";
  return "Tersinkron";
}

/** Calm one-line status for opt-in review schedule sync once enabled. */
export function reviewSyncStatus(store: SyncStatusStore): string {
  const label = syncLabel(store);
  if (label !== null) return label;
  if (store.phase === "no-relay") return "Server belum diatur";
  if (store.phase === "unsupported") return "Tidak didukung";
  if (store.phase === "failed") return "Gagal sinkron";
  return "Menghubungkan…";
}
