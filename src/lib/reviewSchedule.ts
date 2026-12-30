/*
 * Murajaah Harian: spaced repetition over bookmarked ayat. Pure rules plus
 * reading and writing its own localStorage key, which is outside the synced
 * store: ratings never leave this device and nothing here touches reading
 * position, Khatam progress or audio settings.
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
}

/** Entries by "surah:ayah". */
export type ReviewSchedule = Readonly<Record<string, ReviewEntry>>;

export interface DueAyah extends ReviewEntry {
  key: string;
  surah: number;
  ayah: number;
}

export type Clock = () => Date;
export const today = (clock: Clock = () => new Date()): string => dayKey(clock());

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
): ReviewSchedule {
  const added = keys.filter((key) => isAyahKey(key) && !(key in schedule));
  if (added.length === 0) return schedule;
  return {
    ...schedule,
    ...Object.fromEntries(
      added.map((key): [string, ReviewEntry] => [key, { step: 0, due: day, reviewed: null }]),
    ),
  };
}

export function unenroll(schedule: ReviewSchedule, key: string): ReviewSchedule {
  if (!(key in schedule)) return schedule;
  const { [key]: _removed, ...others } = schedule;
  return others;
}

/** Puts back what `unenroll` took, unless the ayah was scheduled again meanwhile. */
export const restore = (
  schedule: ReviewSchedule,
  key: string,
  entry: ReviewEntry,
): ReviewSchedule => (key in schedule ? schedule : { ...schedule, [key]: entry });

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
): RateResult {
  const entry = schedule[key];
  if (!entry) return { _tag: "NotEnrolled" };
  if (entry.reviewed === day) return { _tag: "AlreadyReviewed" };
  if (entry.due > day) return { _tag: "NotDue", due: entry.due };
  const step = nextStep(entry.step, rating);
  const intervalDays = REVIEW_INTERVALS[step];
  return {
    _tag: "Rated",
    intervalDays,
    schedule: { ...schedule, [key]: { step, due: addDays(day, intervalDays), reviewed: day } },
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
const isDay = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && validDate(value);

function validDate(day: string): boolean {
  try {
    return addDays(day, 0) === day;
  } catch {
    return false;
  }
}

function readEntry(value: unknown): ReviewEntry | null {
  if (!isRecord(value)) return null;
  const { due, reviewed } = value;
  const step = STEPS.find((candidate) => candidate === value.step);
  if (step === undefined || !isDay(due) || !(reviewed === null || isDay(reviewed))) return null;
  return { step, due, reviewed };
}

export type ScheduleIssue = { _tag: "Unreadable" } | { _tag: "InvalidEntries"; count: number };

export interface ParsedSchedule {
  schedule: ReviewSchedule;
  issue: ScheduleIssue | null;
}

const unreadable: ParsedSchedule = { schedule: {}, issue: { _tag: "Unreadable" } };

/** Keeps every entry that validates; one bad entry never costs the others. */
export function parseSchedule(raw: string | null): ParsedSchedule {
  if (raw === null) return { schedule: {}, issue: null };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return unreadable;
  }
  if (!isRecord(value) || !isRecord(value.entries)) return unreadable;
  const entries = Object.entries(value.entries);
  const valid = entries.flatMap(([key, item]): [string, ReviewEntry][] => {
    const entry = isAyahKey(key) ? readEntry(item) : null;
    return entry ? [[key, entry]] : [];
  });
  const count = entries.length - valid.length;
  return {
    schedule: Object.fromEntries(valid),
    issue: count > 0 ? { _tag: "InvalidEntries", count } : null,
  };
}

export const serializeSchedule = (schedule: ReviewSchedule): string =>
  JSON.stringify({ version: 1, entries: schedule });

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
