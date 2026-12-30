import {
  canonicalJson,
  numberToAyah,
  SyncEngine,
  SyncError,
  unionRanges,
  type EncryptedAccountBackup,
  type JsonValue,
  type PairingJoin,
  type SyncAppId,
  type SyncChange,
  type SyncStorage,
  type SyncTransport,
  type WaitOptions,
} from "../../vendor/@efektif/sync";
import type { StoreApi } from "zustand";

import { ayahNumberOrNull, coversRange, type Khatams } from "./khatam";
import { isKhatamPlan, mergePlans } from "./khatamPlanner";
import { normalizeTag, readNote, type AyahTags, type Notes } from "./notes";
import { isAyahKey, sanitizePersistedState } from "./persistedState";
import {
  createMemoryReviewStore,
  isReviewTombstone,
  mergeReviewSchedules,
  readReviewRecord,
  type ReviewRecord,
  type ReviewRecords,
  type ReviewScheduleStore,
} from "./reviewSchedule";
import type { Bookmark, LastViewed, QuranState } from "./store";
import {
  EMPTY_SHADOW,
  SYNC_CATEGORIES,
  type SyncCategory,
  type SyncSettingsStore,
  type SyncShadow,
} from "./syncSettings";

const APP: SyncAppId = "quran";
const PLAN_RECORD = "khatam-plan";
const NOTES_RECORD = "ayah-notes";
const TAGS_RECORD = "ayah-tags";
export const REVIEW_RECORD = "review-schedule";
const REVIEW_BATCH_SIZE = 50;

/**
 * Store fields that follow the reader to every device. Left out on purpose:
 * `location` (devices travel separately), the reading log and dismissals.
 */
const SETTING_KEYS = [
  "theme",
  "readingMode",
  "idTranslation",
  "enTranslation",
  "hiddenTranslations",
  "sholatMethod",
  "audioAutoAdvance",
  "keyboardShortcuts",
] as const satisfies readonly (keyof QuranState)[];

type QuranStore = Pick<StoreApi<QuranState>, "getState" | "setState" | "subscribe">;

/** Everything one category syncs, in one comparable value. */
type Categories = { [K in SyncCategory]: NonNullable<SyncShadow[K]> };

export interface QuranSyncOptions {
  store: QuranStore;
  settings: SyncSettingsStore;
  transport: SyncTransport;
  storage: SyncStorage;
  /** Separate store for Murajaah Harian; defaults to an empty in-memory store. */
  reviewStore?: ReviewScheduleStore;
  now?: () => number;
  /** A remote change could not be written to the store. */
  onError?: (error: unknown) => void;
}

/**
 * Keeps the reader's store and one sync engine in agreement. Local changes are
 * always sent before remote ones are applied, so applying never undoes a tap.
 */
export class QuranSync {
  readonly engine: SyncEngine;
  readonly #store: QuranStore;
  readonly #reviewStore: ReviewScheduleStore;
  readonly #settings: SyncSettingsStore;
  readonly #unsubscribe: () => void;
  #flushing: Promise<void> | null = null;
  #remoteChanged = false;
  #closed = false;

  private constructor(
    engine: SyncEngine,
    { store, settings, onError }: QuranSyncOptions,
    reviewStore: ReviewScheduleStore,
  ) {
    this.engine = engine;
    this.#store = store;
    this.#reviewStore = reviewStore;
    this.#settings = settings;
    this.#unsubscribe = engine.subscribe((event) => {
      if (event.type !== "records" || event.origin !== "remote") return;
      this.#remoteChanged = true;
      this.flush().catch((error: unknown) => onError?.(error));
    });
  }

  static async open(options: QuranSyncOptions): Promise<QuranSync> {
    const { transport, storage, now } = options;
    const reviewStore = options.reviewStore ?? createMemoryReviewStore();
    const engine = await SyncEngine.open({ transport, storage, now });
    // The engine may already hold remote changes the store never got.
    const sync = new QuranSync(engine, options, reviewStore);
    sync.#guardEmptyReviewStorage();
    sync.#remoteChanged = true;
    return sync;
  }

  /** Lets running work finish, so another engine can take over the storage. */
  async close(): Promise<void> {
    this.#closed = true;
    this.#unsubscribe();
    await this.#flushing?.catch(() => undefined);
    if (this.engine.getState().syncing) await this.engine.sync().catch(() => undefined);
  }

  // --- Joining and leaving ---------------------------------------------------

  /** Returns the recovery phrase. It is not stored: show it now. */
  async create(deviceName: string): Promise<string> {
    this.#forgetAgreement();
    const { recoveryPhrase } = await this.engine.createVault(deviceName, [APP]);
    return recoveryPhrase;
  }

  async restoreFromPhrase(phrase: string, deviceName: string): Promise<void> {
    this.#forgetAgreement();
    await this.engine.restoreFromPhrase(phrase, deviceName, [APP]);
  }

  async restoreFromAccountBackup(
    envelope: EncryptedAccountBackup,
    passphrase: string,
    deviceName: string,
  ): Promise<void> {
    this.#forgetAgreement();
    const secret = { kind: "passphrase", passphrase } as const;
    await this.engine.restoreFromAccountBackup(envelope, secret, deviceName, { apps: [APP] });
  }

  async completePairing(join: PairingJoin, options?: WaitOptions): Promise<void> {
    this.#forgetAgreement();
    const { apps } = await this.engine.completePairing(join, options);
    if (apps.includes(APP)) return;
    // A code from another Efektif app only carries that app.
    await this.engine.reset();
    throw new SyncError("insufficient_access", "This code does not include the Quran app.");
  }

  /**
   * Encrypts the recovery phrase for an Efektif Account. Vault and data stay as
   * they are. Without an access token the caller has to keep `backup`.
   */
  linkAccount(input: {
    email: string;
    passphrase: string;
    recoveryPhrase?: string;
    accessToken?: string;
  }): Promise<{ readonly backup: EncryptedAccountBackup; readonly uploaded: boolean }> {
    const { email, passphrase, recoveryPhrase, accessToken } = input;
    return this.engine.linkAccount(
      { accountId: email, email, ...(accessToken && { accessToken }) },
      { kind: "passphrase", passphrase },
      recoveryPhrase ? { recoveryPhrase } : {},
    );
  }

  /** Leaves the vault. Bookmarks, progress and settings stay on this device. */
  async leave(): Promise<void> {
    await this.engine.reset();
    this.#forgetAgreement();
  }

  setCategory(category: SyncCategory, enabled: boolean): Promise<void> {
    const { categories, shadow } = this.#settings.get();
    this.#settings.update({
      categories: { ...categories, [category]: enabled },
      // Merge again when it comes back on: both sides may have moved.
      shadow: { ...shadow, [category]: null },
    });
    return this.flush();
  }

  // --- Syncing ---------------------------------------------------------------

  /** Sends local changes, then receives. Throws a `SyncError` when offline. */
  async sync(): Promise<void> {
    if (this.engine.getState().status === "uninitialized") return;
    await this.flush();
    await this.engine.sync();
    // The first sync merges local data into the vault: send that along.
    await this.flush();
    if (!this.#closed && this.engine.getState().pendingChanges > 0) await this.engine.sync();
  }

  /** Brings store and engine into agreement on this device. Works offline. */
  flush(): Promise<void> {
    this.#flushing ??= this.#reconcile();
    return this.#flushing;
  }

  async #reconcile(): Promise<void> {
    await Promise.resolve();
    try {
      while (!this.#closed && this.engine.getState().status === "ready") {
        this.#mergeNewCategories();
        const { shadow } = this.#settings.get();
        const local = this.#local();
        const active = this.#agreedCategories();
        const changes = active.flatMap((category) => changesSince(category, shadow, local));
        if (changes.length > 0) {
          for (const change of changes) await this.engine.enqueueChange(change);
          this.#agree(active, local);
          // A read queued late can lose to a newer one already in the vault: show that one.
          if (active.includes("progress") && this.#outdated(local)) this.#remoteChanged = true;
          continue;
        }
        // From here to the end nothing awaits, so no tap can slip in between.
        if (!this.#remoteChanged) return;
        this.#remoteChanged = false;
        const remote = this.#remote(local);
        // The plan and review schedule are merged, not replaced: a late write
        // from another device must not lower them, and whatever the vault lacks
        // is sent next round.
        const vaultPlan = remote.progress.plan;
        const plan = mergePlans(local.progress.plan ?? null, vaultPlan ?? null);
        this.#store.setState(
          toStore({ ...remote, progress: { ...remote.progress, plan } }, active),
        );
        if (active.includes("review")) {
          this.#reviewStore.write(mergeReviewSchedules(local.review, remote.review));
        }
        // What was applied, not what the store holds now: a subscriber may have
        // changed it already, and that still has to be sent.
        this.#agree(active, remote);
      }
    } finally {
      this.#flushing = null;
    }
  }

  /**
   * First agreement on a category, once the relay's data is here: bookmarks and
   * ayat read are joined, the newest position wins, and settings already in the
   * vault win over this device's.
   */
  #mergeNewCategories(): void {
    if (this.engine.getState().lastSyncedAt === null) return;
    const { categories, shadow } = this.#settings.get();
    const added = SYNC_CATEGORIES.filter((item) => categories[item] && shadow[item] === null);
    if (added.length === 0) return;

    const local = this.#local();
    const known = this.#known();
    const remote = this.#remote(local);
    const localIsNewer =
      (local.progress.lastViewed?.timestamp ?? 0) > (known.progress.lastViewed?.timestamp ?? 0);
    const merged: Categories = {
      bookmarks: { ...local.bookmarks, ...remote.bookmarks },
      progress: {
        lastViewed: localIsNewer ? local.progress.lastViewed : remote.progress.lastViewed,
        khatams: mergeKhatams(local.progress.khatams, remote.progress.khatams),
        plan: mergePlans(local.progress.plan ?? null, remote.progress.plan ?? null),
      },
      settings: remote.settings,
      notes: mergeNotes(local.notes, remote.notes),
      review: mergeReviewSchedules(local.review, remote.review),
    };
    this.#store.setState(toStore(merged, added));
    if (added.includes("review")) this.#reviewStore.write(merged.review);
    // Agreeing on what the vault had makes the rest a local change to send.
    this.#agree(added, known);
  }

  #local(): Categories {
    return readStore(this.#store.getState(), this.#reviewStore.read());
  }

  /** Fresh or wiped review storage must merge from the vault instead of assuming agreement. */
  #guardEmptyReviewStorage(): void {
    const { shadow } = this.#settings.get();
    if (shadow.review !== null && Object.keys(this.#reviewStore.read()).length === 0) {
      this.#settings.update({ shadow: { ...shadow, review: null } });
    }
  }

  #agreedCategories(): SyncCategory[] {
    const { categories, shadow } = this.#settings.get();
    return SYNC_CATEGORIES.filter((item) => categories[item] && shadow[item] !== null);
  }

  #agree(categories: readonly SyncCategory[], agreed: Categories): void {
    const next = Object.fromEntries(categories.map((item) => [item, agreed[item]]));
    this.#settings.update({ shadow: { ...this.#settings.get().shadow, ...next } });
  }

  #forgetAgreement(): void {
    this.#settings.update({ shadow: EMPTY_SHADOW });
  }

  /** Exactly what the vault holds, without values this version cannot read. */
  #known(): Categories {
    const keys = this.engine.getRecord(APP, "or-set", "bookmarks") ?? [];
    const dates = this.engine.getRecord(APP, "lww", "bookmark-dates") ?? {};
    const progress = this.engine.getRecord(APP, "quran", "progress");
    const settings = this.engine.getRecord(APP, "lww", "settings") ?? {};
    const lastRead = progress?.lastRead ?? null;
    // Its own record, which versions without the planner never read.
    const plan = this.engine.getRecord(APP, "lww", PLAN_RECORD)?.plan;
    const valid = sanitizePersistedState(settings);
    const notes = this.engine.getRecord(APP, "lww", NOTES_RECORD) ?? {};
    const pairs = this.engine.getRecord(APP, "or-set", TAGS_RECORD) ?? [];
    const review = this.engine.getRecord(APP, "lww", REVIEW_RECORD) ?? {};
    return {
      bookmarks: Object.fromEntries(
        keys.filter(isAyahKey).map((key) => {
          const date = dates[key];
          return [key, typeof date === "number" && date >= 0 ? Math.floor(date) : 0];
        }),
      ),
      progress: {
        lastViewed: lastRead && {
          surahNumber: lastRead.surah,
          ayahNumber: lastRead.ayah,
          timestamp: lastRead.at,
        },
        khatams: Object.fromEntries(
          (progress?.khatams ?? []).map(({ khatam, ranges }) => [String(khatam), ranges]),
        ),
        plan: isKhatamPlan(plan) ? plan : null,
      },
      settings: Object.fromEntries(
        SETTING_KEYS.filter((key) => key in valid).map((key) => [key, valid[key] as JsonValue]),
      ),
      notes: {
        notes: Object.fromEntries(
          Object.entries(notes).flatMap(([key, value]) => {
            const note = isAyahKey(key) ? readNote(value) : null;
            return note === null ? [] : [[key, note] as const];
          }),
        ),
        tags: pairs.filter(isTagPair).sort(),
      },
      review: Object.fromEntries(
        Object.entries(review).flatMap(([key, value]): [string, ReviewRecord][] => {
          const record = isAyahKey(key) ? readReviewRecord(value) : null;
          return record === null ? [] : [[key, record]];
        }),
      ),
    };
  }

  #outdated({ progress: { lastViewed } }: Categories): boolean {
    const known = this.#known().progress.lastViewed;
    return lastViewed !== null && known !== null && known.timestamp > lastViewed.timestamp;
  }

  /** The vault's view of this device: local values fill what it does not know. */
  #remote(local: Categories): Categories {
    const { bookmarks, progress, settings, notes, review } = this.#known();
    return {
      bookmarks: Object.fromEntries(
        Object.entries(bookmarks).map(([key, date]) => [key, date || (local.bookmarks[key] ?? 0)]),
      ),
      progress: {
        lastViewed: progress.lastViewed ?? local.progress.lastViewed,
        khatams: progress.khatams,
        plan: progress.plan,
      },
      settings: { ...local.settings, ...settings },
      notes,
      review,
    };
  }
}

/** One tag on one ayah, as the OR-set holds it: "2:255 doa". */
const tagPair = (key: string, tag: string): string => `${key} ${tag}`;

function splitTagPair(pair: string): [key: string, tag: string] {
  const space = pair.indexOf(" ");
  return [pair.slice(0, space), pair.slice(space + 1)];
}

/** Pairs this version cannot show are left alone in the vault. */
const isTagPair = (value: unknown): value is string => {
  if (typeof value !== "string") return false;
  const [key, tag] = splitTagPair(value);
  return isAyahKey(key) && tag !== "" && normalizeTag(tag) === tag;
};

function readStore(state: QuranState, review: ReviewRecords): Categories {
  const { lastViewed } = state;
  const position = lastViewed && {
    surah: lastViewed.surahNumber,
    ayah: lastViewed.ayahNumber,
  };
  return {
    bookmarks: Object.fromEntries(
      state.bookmarks
        .map(({ surah, ayah, createdAt }): [string, number] => [
          `${surah}:${ayah}`,
          Math.max(0, Math.floor(createdAt)),
        ])
        .filter(([key]) => isAyahKey(key)),
    ),
    progress: {
      lastViewed: position && ayahNumberOrNull(position) !== null ? lastViewed : null,
      khatams: state.khatams,
      plan: state.khatamPlan,
    },
    settings: Object.fromEntries(SETTING_KEYS.map((key) => [key, state[key] as JsonValue])),
    notes: {
      notes: state.notes,
      tags: Object.entries(state.tags)
        .flatMap(([key, tags]) => tags.map((tag) => tagPair(key, tag)))
        .sort(),
    },
    review,
  };
}

function toStore(from: Categories, categories: readonly SyncCategory[]): Partial<QuranState> {
  return {
    ...(categories.includes("bookmarks") && {
      bookmarks: Object.entries(from.bookmarks).map(([key, createdAt]): Bookmark => {
        const [surah, ayah] = key.split(":").map(Number);
        return { surah, ayah, createdAt };
      }),
    }),
    ...(categories.includes("progress") && {
      lastViewed: from.progress.lastViewed,
      khatams: from.progress.khatams,
      khatamPlan: from.progress.plan ?? null,
    }),
    ...(categories.includes("notes") && {
      notes: from.notes.notes,
      tags: tagsByAyah(from.notes.tags),
    }),
    // Only validated SETTING_KEYS get here.
    ...(categories.includes("settings") && (from.settings as Partial<QuranState>)),
  };
}

function tagsByAyah(pairs: readonly string[]): AyahTags {
  const tags: AyahTags = {};
  for (const [key, tag] of [...pairs].sort().map(splitTagPair)) (tags[key] ??= []).push(tag);
  return tags;
}

/** First agreement: keep every tag, and the later note where both wrote one. */
function mergeNotes(local: Categories["notes"], remote: Categories["notes"]): Categories["notes"] {
  const notes: Notes = { ...local.notes };
  for (const [key, theirs] of Object.entries(remote.notes)) {
    const ours = notes[key];
    if (ours === undefined || theirs.updatedAt >= ours.updatedAt) notes[key] = theirs;
  }
  return { notes, tags: [...new Set([...local.tags, ...remote.tags])].sort() };
}

function mergeKhatams(a: Khatams, b: Khatams): Khatams {
  const cycles = new Set([...Object.keys(a), ...Object.keys(b)]);
  return Object.fromEntries(
    [...cycles].map((cycle) => [cycle, unionRanges(a[cycle] ?? [], b[cycle] ?? [])]),
  );
}

/** What has to be sent so the vault knows everything that happened since `shadow`. */
function changesSince(category: SyncCategory, shadow: SyncShadow, local: Categories): SyncChange[] {
  switch (category) {
    case "bookmarks":
      return bookmarkChanges(shadow.bookmarks ?? {}, local.bookmarks);
    case "progress":
      return progressChanges(shadow.progress ?? { lastViewed: null, khatams: {} }, local.progress);
    case "settings": {
      const before = shadow.settings ?? {};
      const changed = Object.entries(local.settings).filter(
        ([key, value]) => !(key in before) || canonicalJson(before[key]) !== canonicalJson(value),
      );
      if (changed.length === 0) return [];
      const set = Object.fromEntries(changed);
      return [{ type: "lww", appId: APP, recordId: "settings", set }];
    }
    case "notes":
      return noteChanges(shadow.notes ?? { notes: {}, tags: [] }, local.notes);
    case "review":
      return reviewChanges(shadow.review ?? {}, local.review);
  }
}

function reviewRecordToJson(record: ReviewRecord): JsonValue {
  if (isReviewTombstone(record)) {
    return { deleted: true, updatedAt: record.updatedAt };
  }
  return record.updatedAt === undefined
    ? { step: record.step, due: record.due, reviewed: record.reviewed }
    : {
        step: record.step,
        due: record.due,
        reviewed: record.reviewed,
        updatedAt: record.updatedAt,
      };
}

/**
 * Only changed active entries and explicit tombstones are sent; missing local
 * keys never emit deletions so cleared storage cannot wipe the vault.
 */
function reviewChanges(before: ReviewRecords, after: ReviewRecords): SyncChange[] {
  const changed = Object.entries(after).flatMap(([key, record]): [string, JsonValue][] => {
    if (!isAyahKey(key)) return [];
    const nextJson = reviewRecordToJson(record);
    const previous = Object.hasOwn(before, key) ? before[key] : undefined;
    if (
      previous !== undefined &&
      canonicalJson(reviewRecordToJson(previous)) === canonicalJson(nextJson)
    ) {
      return [];
    }
    return [[key, nextJson]];
  });
  const changes: SyncChange[] = [];
  for (let index = 0; index < changed.length; index += REVIEW_BATCH_SIZE) {
    changes.push({
      type: "lww",
      appId: APP,
      recordId: REVIEW_RECORD,
      set: Object.fromEntries(changed.slice(index, index + REVIEW_BATCH_SIZE)),
    });
  }
  return changes;
}

function bookmarkChanges(
  before: Categories["bookmarks"],
  after: Categories["bookmarks"],
): SyncChange[] {
  const dated = Object.entries(after).filter(([key, createdAt]) => before[key] !== createdAt);
  const added = Object.keys(after).filter((key) => !(key in before));
  const removed = Object.keys(before).filter((key) => !(key in after));
  const target = { type: "or-set", appId: APP, recordId: "bookmarks" } as const;
  return [
    // Kept apart from the set: a date inside the value would make the same ayah
    // saved on two devices count twice.
    ...(dated.length > 0
      ? [
          {
            type: "lww",
            appId: APP,
            recordId: "bookmark-dates",
            set: Object.fromEntries(dated),
          } as const,
        ]
      : []),
    ...added.map((key) => ({ ...target, add: key })),
    ...removed.map((key) => ({ ...target, remove: key })),
  ];
}

/** One change per note, so a long one never makes an oversized push. */
function noteChanges(before: Categories["notes"], after: Categories["notes"]): SyncChange[] {
  const note = { type: "lww", appId: APP, recordId: NOTES_RECORD } as const;
  const tag = { type: "or-set", appId: APP, recordId: TAGS_RECORD } as const;
  const [had, has] = [new Set(before.tags), new Set(after.tags)];
  return [
    ...Object.entries(after.notes)
      .filter(([key, { text }]) => before.notes[key]?.text !== text)
      .map(([key, { text, updatedAt }]) => ({ ...note, set: { [key]: { text, updatedAt } } })),
    // A tombstone, so the deletion reaches devices that still hold the note.
    ...Object.keys(before.notes)
      .filter((key) => !(key in after.notes))
      .map((key) => ({ ...note, remove: [key] })),
    ...after.tags.filter((pair) => !had.has(pair)).map((add) => ({ ...tag, add })),
    ...before.tags.filter((pair) => !has.has(pair)).map((remove) => ({ ...tag, remove })),
  ];
}

function progressChanges(
  before: Categories["progress"],
  after: Categories["progress"],
): SyncChange[] {
  const target = { type: "quran", appId: "quran", recordId: "progress" } as const;
  const changes: SyncChange[] = [];
  if (after.plan && canonicalJson(before.plan ?? null) !== canonicalJson(after.plan)) {
    const set = { plan: after.plan as unknown as JsonValue };
    changes.push({ type: "lww", appId: APP, recordId: PLAN_RECORD, set });
  }
  if (after.lastViewed !== null && !samePosition(before.lastViewed, after.lastViewed)) {
    const { surahNumber: surah, ayahNumber: ayah, timestamp } = after.lastViewed;
    const at = Number.isFinite(timestamp) ? Math.max(0, timestamp) : 0;
    changes.push({ ...target, lastRead: { surah, ayah, at } });
  }
  for (const [cycle, ranges] of Object.entries(after.khatams)) {
    const khatam = Number(cycle);
    const known = before.khatams[cycle];
    if (known === undefined) changes.push({ ...target, startKhatam: khatam });
    for (const range of ranges) {
      if (coversRange(known ?? [], range)) continue;
      const [from, to] = [numberToAyah(range[0]), numberToAyah(range[1])];
      changes.push({ ...target, read: { khatam, from, to } });
    }
  }
  return changes;
}

const samePosition = (a: LastViewed | null, b: LastViewed): boolean =>
  a !== null &&
  a.surahNumber === b.surahNumber &&
  a.ayahNumber === b.ayahNumber &&
  a.timestamp === b.timestamp;
