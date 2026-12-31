/*
 * Murajaah Harian: spaced repetition over bookmarked ayat. Pure rules, CRDT
 * merge with tombstones, and storage codec for its own localStorage key.
 * Syncing is opt-in (off by default) via QuranSync; nothing here touches
 * reading position, Khatam progress or audio settings.
 */

import { addDays, dayKey } from "./khatamPlanner";
import { isAyahKey } from "./persistedState";

export const REVIEW_STORAGE_KEY = "quran-review-schedule";

/** Days until the next review, by step. */
export const REVIEW_INTERVALS = [1, 3, 7, 14, 30] as const;
const STEPS = [0, 1, 2, 3, 4] as const;
export type ReviewStep = (typeof STEPS)[number];

export type ReviewRating = "again" | "good" | "easy";

export interface ReviewEntry {
  step: ReviewStep;
  /** Local "YYYY-MM-DD"; due on this day and every day after until rated. */
  due: string;
  reviewed: string | null;
  /** Epoch ms when this entry was last created, rated or restored. Optional for legacy entries. */
  updatedAt?: number;
  deleted?: false;
}

/** Marker left by `unenrollRecord` so removal syncs instead of resurrecting on another device. */
export interface ReviewTombstone {
  deleted: true;
  updatedAt: number;
}

export type ReviewRecord = ReviewEntry | ReviewTombstone;

/** Active entries by "surah:ayah". */
export type ReviewSchedule = Readonly<Record<string, ReviewEntry>>;

/** Active entries and tombstones by "surah:ayah", for CRDT merge and opt-in sync. */
export type ReviewRecords = Readonly<Record<string, ReviewRecord>>;

export interface ReviewScheduleStore {
  read(): ReviewRecords;
  write(records: ReviewRecords): void;
  subscribe(listener: () => void): () => void;
}

export interface DueAyah extends ReviewEntry {
  key: string;
  surah: number;
  ayah: number;
}

export type Clock = () => Date;
export const today = (clock: Clock = () => new Date()): string => dayKey(clock());

export function isReviewTombstone(record: ReviewRecord): record is ReviewTombstone {
  return record.deleted === true;
}

const isTimestamp = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Strictly later than the record it replaces, even if a peer clock ran ahead. */
function nextTimestamp(now: number, ...previous: (number | undefined)[]): number {
  const safeNow = Number.isFinite(now) ? Math.max(0, Math.floor(now)) : 0;
  return previous.reduce<number>(
    (best, prev) => (prev !== undefined && isTimestamp(prev) ? Math.max(best, prev + 1) : best),
    safeNow,
  );
}

// --- Rules -----------------------------------------------------------------

export function nextStep(step: ReviewStep, rating: ReviewRating): ReviewStep {
  if (rating === "again") return 0;
  return STEPS[Math.min(step + (rating === "good" ? 1 : 2), STEPS.length - 1)];
}

/** What a rating would schedule, for the button that gives it. */
export const intervalFor = (step: ReviewStep, rating: ReviewRating): number =>
  REVIEW_INTERVALS[nextStep(step, rating)];

/** New ayat are due at once. Ayat already scheduled keep their progress. */
export function enroll(
  schedule: ReviewSchedule,
  keys: readonly string[],
  day: string,
  now?: number,
): ReviewSchedule {
  const added = keys.filter((key) => isAyahKey(key) && !Object.hasOwn(schedule, key));
  if (added.length === 0) return schedule;
  const stamp = now === undefined ? undefined : nextTimestamp(now);
  return {
    ...schedule,
    ...Object.fromEntries(
      added.map((key): [string, ReviewEntry] => [
        key,
        stamp === undefined
          ? { step: 0, due: day, reviewed: null }
          : { step: 0, due: day, reviewed: null, updatedAt: stamp },
      ]),
    ),
  };
}

export function unenroll(schedule: ReviewSchedule, key: string): ReviewSchedule {
  if (!Object.hasOwn(schedule, key)) return schedule;
  const { [key]: _removed, ...others } = schedule;
  return others;
}

/** Puts back what `unenroll` took, unless the ayah was scheduled again meanwhile. */
export function restore(
  schedule: ReviewSchedule,
  key: string,
  entry: ReviewEntry,
  now?: number,
): ReviewSchedule {
  if (Object.hasOwn(schedule, key)) return schedule;
  const restored: ReviewEntry =
    now === undefined ? entry : { ...entry, updatedAt: nextTimestamp(now, entry.updatedAt) };
  return { ...schedule, [key]: restored };
}

export type RateResult =
  | { _tag: "Rated"; schedule: ReviewSchedule; intervalDays: number }
  | { _tag: "NotEnrolled" }
  | { _tag: "AlreadyReviewed" }
  | { _tag: "NotDue"; due: string };

/** Counts one rating per ayah per day; anything else leaves the schedule alone. */
export function rate(
  schedule: ReviewSchedule,
  key: string,
  rating: ReviewRating,
  day: string,
  now?: number,
): RateResult {
  const entry = Object.hasOwn(schedule, key) ? schedule[key] : undefined;
  if (!entry) return { _tag: "NotEnrolled" };
  if (entry.reviewed === day) return { _tag: "AlreadyReviewed" };
  if (entry.due > day) return { _tag: "NotDue", due: entry.due };
  const step = nextStep(entry.step, rating);
  const intervalDays = REVIEW_INTERVALS[step];
  const nextEntry: ReviewEntry =
    now === undefined
      ? { step, due: addDays(day, intervalDays), reviewed: day }
      : {
          step,
          due: addDays(day, intervalDays),
          reviewed: day,
          updatedAt: nextTimestamp(now, entry.updatedAt),
        };
  return {
    _tag: "Rated",
    intervalDays,
    schedule: { ...schedule, [key]: nextEntry },
  };
}

// --- Tombstone-aware record operations & CRDT merge ------------------------

function ownRecord(records: ReviewRecords, key: string): ReviewRecord | undefined {
  return Object.hasOwn(records, key) ? records[key] : undefined;
}

/** Enrolls ayat not currently active, replacing any older tombstone with a newer timestamp. */
export function enrollRecords(
  records: ReviewRecords,
  keys: readonly string[],
  day: string,
  now: number,
): ReviewRecords {
  const added = keys.filter((key) => {
    if (!isAyahKey(key)) return false;
    const existing = ownRecord(records, key);
    return existing === undefined || isReviewTombstone(existing);
  });
  if (added.length === 0) return records;
  return {
    ...records,
    ...Object.fromEntries(
      added.map((key): [string, ReviewEntry] => {
        const existing = ownRecord(records, key);
        const updatedAt = nextTimestamp(now, existing?.updatedAt);
        return [key, { step: 0, due: day, reviewed: null, updatedAt }];
      }),
    ),
  };
}

/** Removes an active ayah by writing a tombstone strictly newer than the entry it replaces. */
export function unenrollRecord(records: ReviewRecords, key: string, now: number): ReviewRecords {
  const existing = ownRecord(records, key);
  if (existing === undefined || isReviewTombstone(existing)) return records;
  const tombstone: ReviewTombstone = {
    deleted: true,
    updatedAt: nextTimestamp(now, existing.updatedAt),
  };
  return { ...records, [key]: tombstone };
}

/** Restores an unenrolled ayah unless it is already active again. */
export function restoreRecord(
  records: ReviewRecords,
  key: string,
  entry: ReviewEntry,
  now: number,
): ReviewRecords {
  if (!isAyahKey(key)) return records;
  const existing = ownRecord(records, key);
  if (existing !== undefined && !isReviewTombstone(existing)) return records;
  const updatedAt = nextTimestamp(now, existing?.updatedAt, entry.updatedAt);
  const restored: ReviewEntry = {
    step: entry.step,
    due: entry.due,
    reviewed: entry.reviewed,
    updatedAt,
  };
  return { ...records, [key]: restored };
}

export type RateRecordsResult =
  | { _tag: "Rated"; records: ReviewRecords; intervalDays: number }
  | { _tag: "NotEnrolled" }
  | { _tag: "AlreadyReviewed" }
  | { _tag: "NotDue"; due: string };

/** Rates an active ayah inside a tombstone-preserving record map. */
export function rateRecord(
  records: ReviewRecords,
  key: string,
  rating: ReviewRating,
  day: string,
  now: number,
): RateRecordsResult {
  const existing = ownRecord(records, key);
  if (existing === undefined || isReviewTombstone(existing)) return { _tag: "NotEnrolled" };
  if (existing.reviewed === day) return { _tag: "AlreadyReviewed" };
  if (existing.due > day) return { _tag: "NotDue", due: existing.due };
  const step = nextStep(existing.step, rating);
  const intervalDays = REVIEW_INTERVALS[step];
  const nextEntry: ReviewEntry = {
    step,
    due: addDays(day, intervalDays),
    reviewed: day,
    updatedAt: nextTimestamp(now, existing.updatedAt),
  };
  return {
    _tag: "Rated",
    intervalDays,
    records: { ...records, [key]: nextEntry },
  };
}

function compareReviewed(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return a < b ? -1 : 1;
}

/**
 * Total order on active entries: latest `reviewed` day, then latest `updatedAt`,
 * then higher `step` (progress never regresses), then later `due` as a
 * commutative tie-break.
 */
function compareActiveEntries(a: ReviewEntry, b: ReviewEntry): number {
  const byReviewed = compareReviewed(a.reviewed, b.reviewed);
  if (byReviewed !== 0) return byReviewed;
  const byUpdatedAt = (a.updatedAt ?? 0) - (b.updatedAt ?? 0);
  if (byUpdatedAt !== 0) return byUpdatedAt;
  const byStep = a.step - b.step;
  if (byStep !== 0) return byStep;
  if (a.due !== b.due) return a.due < b.due ? -1 : 1;
  return (a.updatedAt !== undefined ? 1 : 0) - (b.updatedAt !== undefined ? 1 : 0);
}

/** Commutative, idempotent CRDT merge of two records for the same ayah. */
export function mergeReviewRecord(local: ReviewRecord, remote: ReviewRecord): ReviewRecord {
  if (isReviewTombstone(local) && isReviewTombstone(remote)) {
    return local.updatedAt >= remote.updatedAt ? local : remote;
  }
  if (isReviewTombstone(local)) {
    return local.updatedAt > (remote.updatedAt ?? 0) ? local : remote;
  }
  if (isReviewTombstone(remote)) {
    return remote.updatedAt > (local.updatedAt ?? 0) ? remote : local;
  }
  return compareActiveEntries(local, remote) >= 0 ? local : remote;
}

/**
 * Pure CRDT merge of two devices' review schedules:
 * - Union of scheduled ayahs on first merge.
 * - Per-ayah winner: latest `reviewed` day -> latest `updatedAt` -> higher `step`.
 * - Tombstone vs active entry resolved deterministically by `updatedAt`.
 */
export function mergeReviewSchedules(local: ReviewRecords, remote: ReviewRecords): ReviewRecords {
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  const merged: [string, ReviewRecord][] = [];
  for (const key of keys) {
    if (!isAyahKey(key)) continue;
    const ours = ownRecord(local, key);
    const theirs = ownRecord(remote, key);
    if (ours === undefined && theirs === undefined) continue;
    if (ours === undefined && theirs !== undefined) {
      merged.push([key, theirs]);
    } else if (theirs === undefined && ours !== undefined) {
      merged.push([key, ours]);
    } else if (ours !== undefined && theirs !== undefined) {
      merged.push([key, mergeReviewRecord(ours, theirs)]);
    }
  }
  return Object.fromEntries(merged);
}

/** Extracts only active (non-tombstone) entries for UI queues and local display. */
export function activeSchedule(records: ReviewRecords): ReviewSchedule {
  return Object.fromEntries(
    Object.entries(records).flatMap(([key, item]): [string, ReviewEntry][] =>
      isReviewTombstone(item) ? [] : [[key, item]],
    ),
  );
}

/** Extracts tombstone timestamps by ayah key. */
export function tombstonesOf(records: ReviewRecords): Readonly<Record<string, number>> {
  return Object.fromEntries(
    Object.entries(records).flatMap(([key, item]): [string, number][] =>
      isReviewTombstone(item) ? [[key, item.updatedAt]] : [],
    ),
  );
}

/** Combines active entries and tombstone timestamps into a single record map. */
export function toReviewRecords(
  schedule: ReviewSchedule,
  tombstones?: Readonly<Record<string, number>>,
): ReviewRecords {
  if (!tombstones || Object.keys(tombstones).length === 0) return schedule;
  const tombRecords: ReviewRecords = Object.fromEntries(
    Object.entries(tombstones).flatMap(([key, updatedAt]): [string, ReviewTombstone][] =>
      isAyahKey(key) && isTimestamp(updatedAt) ? [[key, { deleted: true, updatedAt }]] : [],
    ),
  );
  return mergeReviewSchedules(schedule, tombRecords);
}

/** In-memory ReviewScheduleStore for tests and default DI when DOM storage is absent. */
export function createMemoryReviewStore(initial: ReviewRecords = {}): ReviewScheduleStore {
  let current: ReviewRecords = initial;
  const listeners = new Set<() => void>();
  return {
    read: () => current,
    write(records) {
      current = records;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Scheduled ayat that are still bookmarked; the rest wait, ignored. */
function active(schedule: ReviewSchedule, bookmarked: ReadonlySet<string>): DueAyah[] {
  return Object.entries(schedule).flatMap(([key, entry]) => {
    if (!bookmarked.has(key)) return [];
    const [surah, ayah] = key.split(":").map(Number);
    return [{ ...entry, key, surah, ayah }];
  });
}

export interface ReviewQueue {
  /** Longest waiting first, then mushaf order. */
  due: DueAyah[];
  scheduled: number;
  /** The closest future review day, or null. */
  nextDay: string | null;
}

export function reviewQueue(
  schedule: ReviewSchedule,
  bookmarked: ReadonlySet<string>,
  day: string,
): ReviewQueue {
  const all = active(schedule, bookmarked);
  return {
    scheduled: all.length,
    due: all
      .filter((item) => item.due <= day)
      .sort((a, b) => a.due.localeCompare(b.due) || a.surah - b.surah || a.ayah - b.ayah),
    nextDay:
      all
        .map((item) => item.due)
        .filter((due) => due > day)
        .sort()[0] ?? null,
  };
}

// --- Saved value -----------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A real calendar day: "2026-02-30" is not one. */
export const isDay = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && validDate(value);

function validDate(day: string): boolean {
  try {
    return addDays(day, 0) === day;
  } catch {
    return false;
  }
}

export function readEntry(value: unknown): ReviewEntry | null {
  if (!isRecord(value)) return null;
  if (value.deleted !== undefined && value.deleted !== false) return null;
  const { due, reviewed, updatedAt } = value;
  const step = STEPS.find((candidate) => candidate === value.step);
  if (step === undefined || !isDay(due) || !(reviewed === null || isDay(reviewed))) return null;
  if (updatedAt === undefined) return { step, due, reviewed };
  if (!isTimestamp(updatedAt)) return null;
  return { step, due, reviewed, updatedAt };
}

export function readTombstone(value: unknown): ReviewTombstone | null {
  if (!isRecord(value)) return null;
  if (value.deleted !== true || !isTimestamp(value.updatedAt)) return null;
  return { deleted: true, updatedAt: value.updatedAt };
}

export function readReviewRecord(value: unknown): ReviewRecord | null {
  return readTombstone(value) ?? readEntry(value);
}

export function isReviewRecord(value: unknown): value is ReviewRecord {
  return readReviewRecord(value) !== null;
}

export function isReviewRecords(value: unknown): value is ReviewRecords {
  return (
    isRecord(value) &&
    Object.entries(value).every(([key, item]) => isAyahKey(key) && isReviewRecord(item))
  );
}

export type ScheduleIssue = { _tag: "Unreadable" } | { _tag: "InvalidEntries"; count: number };

export interface ParsedSchedule {
  schedule: ReviewSchedule;
  issue: ScheduleIssue | null;
}

export interface ParsedReviewRecords extends ParsedSchedule {
  records: ReviewRecords;
  tombstones: Readonly<Record<string, number>>;
}

const unreadableRecords: ParsedReviewRecords = {
  records: {},
  schedule: {},
  tombstones: {},
  issue: { _tag: "Unreadable" },
};

/** Keeps every entry and tombstone that validates; one bad item never costs the others. */
export function parseReviewRecords(raw: string | null): ParsedReviewRecords {
  if (raw === null) return { records: {}, schedule: {}, tombstones: {}, issue: null };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return unreadableRecords;
  }
  if (!isRecord(value) || !isRecord(value.entries)) return unreadableRecords;
  const entries = Object.entries(value.entries);
  const validEntries = entries.flatMap(([key, item]): [string, ReviewEntry][] => {
    const entry = isAyahKey(key) ? readEntry(item) : null;
    return entry ? [[key, entry]] : [];
  });
  let invalidCount = entries.length - validEntries.length;

  const validTombstones: [string, number][] = [];
  if (value.tombstones !== undefined) {
    if (isRecord(value.tombstones)) {
      const tombEntries = Object.entries(value.tombstones);
      for (const [key, stamp] of tombEntries) {
        if (isAyahKey(key) && isTimestamp(stamp)) validTombstones.push([key, stamp]);
        else invalidCount += 1;
      }
    } else {
      invalidCount += 1;
    }
  }

  const rawSchedule: ReviewSchedule = Object.fromEntries(validEntries);
  const rawTombstones: Readonly<Record<string, number>> = Object.fromEntries(validTombstones);
  const records = toReviewRecords(rawSchedule, rawTombstones);
  return {
    records,
    schedule: activeSchedule(records),
    tombstones: tombstonesOf(records),
    issue: invalidCount > 0 ? { _tag: "InvalidEntries", count: invalidCount } : null,
  };
}

/** Keeps every entry that validates; one bad entry never costs the others. */
export function parseSchedule(raw: string | null): ParsedSchedule {
  const { schedule, issue } = parseReviewRecords(raw);
  return { schedule, issue };
}

export function serializeSchedule(
  schedule: ReviewSchedule,
  tombstones?: Readonly<Record<string, number>>,
): string {
  return tombstones && Object.keys(tombstones).length > 0
    ? JSON.stringify({ version: 1, entries: schedule, tombstones })
    : JSON.stringify({ version: 1, entries: schedule });
}

export function serializeReviewRecords(records: ReviewRecords): string {
  return serializeSchedule(activeSchedule(records), tombstonesOf(records));
}

// --- The ayah on a card ----------------------------------------------------

export interface ReviewAyahText {
  text: string;
  translationId: string;
  translationEn: string;
  translations: Record<string, string>;
}

/** One ayah out of `/data/surah/{n}.json`; null when the file is not as expected. */
export function readAyahText(surah: unknown, ayah: number): ReviewAyahText | null {
  if (!isRecord(surah) || !Array.isArray(surah.ayahs)) return null;
  const found: unknown = surah.ayahs.find(
    (item: unknown) => isRecord(item) && item.numberInSurah === ayah,
  );
  if (!isRecord(found)) return null;
  const { text, translationId, translationEn, translations } = found;
  if (typeof text !== "string" || text === "") return null;
  if (typeof translationId !== "string" || typeof translationEn !== "string") return null;
  return {
    text,
    translationId,
    translationEn,
    translations: Object.fromEntries(
      Object.entries(isRecord(translations) ? translations : {}).flatMap(
        ([id, value]): [string, string][] => (typeof value === "string" ? [[id, value]] : []),
      ),
    ),
  };
}
