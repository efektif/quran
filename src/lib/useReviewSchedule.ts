"use client";

/*
 * The Murajaah schedule of this browser as React state, plus a thin store
 * adapter (`reviewScheduleStore`) for DI into QuranSync. Kept apart from the
 * review card so the home page can count due ayat without the audio player.
 */

import { useMemo, useSyncExternalStore } from "react";

import {
  createActivityLog,
  parseActivity,
  reviewedDays,
  summarizeActivity,
  type ActivitySummary,
} from "./reviewActivity";
import {
  enrollRecords,
  parseReviewRecords,
  rateRecord,
  restoreRecord,
  REVIEW_STORAGE_KEY,
  serializeReviewRecords,
  today,
  unenrollRecord,
  type ReviewEntry,
  type ReviewRating,
  type ReviewRecords,
  type ReviewSchedule,
  type ReviewScheduleStore,
  type ScheduleIssue,
} from "./reviewSchedule";

const listeners = new Set<() => void>();
/** Held here when storage is blocked or full, so reviewing still works. */
let unsaved: string | null = null;
const activityLog = createActivityLog(() => localStorage);

function readRaw(): string | null {
  if (unsaved !== null) return unsaved;
  try {
    return localStorage.getItem(REVIEW_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeRaw(raw: string) {
  const previous = readRaw();
  if (raw === previous) return;
  // A rating, removal or merge overwrites `reviewed` days: the streak keeps them.
  activityLog.record(reviewedDays(parseReviewRecords(previous).schedule));
  try {
    localStorage.setItem(REVIEW_STORAGE_KEY, raw);
    unsaved = null;
  } catch {
    unsaved = raw;
  }
  listeners.forEach((listener) => listener());
}

/** Always starts from what is stored now, so another tab's ratings are kept. */
function updateRecords(change: (records: ReviewRecords) => ReviewRecords) {
  const { records } = parseReviewRecords(readRaw());
  const next = change(records);
  if (next === records) return;
  writeRaw(serializeReviewRecords(next));
}

/**
 * Clean store adapter for DI into `QuranSync` without pulling UI or audio
 * player modules into Home or sync chunks.
 */
export const reviewScheduleStore: ReviewScheduleStore = {
  read: () => parseReviewRecords(readRaw()).records,
  write(records) {
    // Keep a fresh empty device empty rather than creating an empty key.
    if (Object.keys(records).length === 0 && readRaw() === null) return;
    writeRaw(serializeReviewRecords(records));
  },
  subscribe(listener) {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === REVIEW_STORAGE_KEY) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  },
};

/** The reader came back: a hidden or cached page may have missed events and timers. */
function subscribeReturn(listener: () => void) {
  const events = ["focus", "pageshow"];
  events.forEach((event) => window.addEventListener(event, listener));
  document.addEventListener("visibilitychange", listener);
  return () => {
    events.forEach((event) => window.removeEventListener(event, listener));
    document.removeEventListener("visibilitychange", listener);
  };
}

function subscribe(listener: () => void) {
  const unsubscribeStore = reviewScheduleStore.subscribe(listener);
  const unsubscribeReturn = subscribeReturn(listener);
  return () => {
    unsubscribeStore();
    unsubscribeReturn();
  };
}

/** The local day, looked at again at midnight and when the reader comes back. */
function subscribeDay(listener: () => void) {
  let timer: number;
  const awaitMidnight = () => {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    timer = window.setTimeout(wake, midnight.getTime() - now.getTime());
  };
  // Timers pause while a device sleeps, so every return sets a fresh one.
  const wake = () => {
    window.clearTimeout(timer);
    awaitMidnight();
    listener();
  };
  awaitMidnight();
  const unsubscribe = subscribeReturn(wake);
  return () => {
    window.clearTimeout(timer);
    unsubscribe();
  };
}

export interface ReviewState {
  schedule: ReviewSchedule;
  issue: ScheduleIssue | null;
  /** Local "YYYY-MM-DD"; empty while prerendering. */
  day: string;
  /** This device's streak and last seven days. */
  activity: ActivitySummary;
  unsaved: boolean;
  enroll: (keys: readonly string[]) => void;
  unenroll: (key: string) => void;
  restore: (key: string, entry: ReviewEntry) => void;
  /** The days until the ayah returns, or null when the rating did not count. */
  rate: (key: string, rating: ReviewRating) => number | null;
}

const actions: Pick<ReviewState, "enroll" | "unenroll" | "restore" | "rate"> = {
  enroll: (keys) => updateRecords((records) => enrollRecords(records, keys, today(), Date.now())),
  unenroll: (key) => updateRecords((records) => unenrollRecord(records, key, Date.now())),
  restore: (key, entry) =>
    updateRecords((records) => restoreRecord(records, key, entry, Date.now())),
  rate: (key, rating) => {
    let days: number | null = null;
    const day = today();
    updateRecords((records) => {
      const result = rateRecord(records, key, rating, day, Date.now());
      if (result._tag !== "Rated") return records;
      days = result.intervalDays;
      activityLog.record([day]);
      return result.records;
    });
    return days;
  },
};

export function useReviewSchedule(): ReviewState {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const day = useSyncExternalStore(
    subscribeDay,
    () => today(),
    () => "",
  );
  const parsed = useMemo(() => parseReviewRecords(raw), [raw]);
  const log = useSyncExternalStore(subscribe, activityLog.read, () => null);
  const activity = useMemo(
    () => summarizeActivity(parseActivity(log), parsed.schedule, day),
    [log, parsed, day],
  );
  return {
    schedule: parsed.schedule,
    issue: parsed.issue,
    ...actions,
    day,
    activity,
    unsaved: unsaved !== null,
  };
}

const DAY_FORMAT = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

export const formatDay = (day: string) => DAY_FORMAT.format(new Date(`${day}T00:00:00Z`));
