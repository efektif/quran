"use client";

/*
 * The Murajaah schedule of this browser as React state. Kept apart from the
 * review card so the home page can count due ayat without the audio player.
 */

import { useMemo, useSyncExternalStore } from "react";

import {
  enroll,
  parseSchedule,
  rate,
  restore,
  REVIEW_STORAGE_KEY,
  serializeSchedule,
  today,
  unenroll,
  type ReviewEntry,
  type ReviewRating,
  type ReviewSchedule,
  type ScheduleIssue,
} from "./reviewSchedule";

const listeners = new Set<() => void>();
/** Held here when storage is blocked or full, so reviewing still works. */
let unsaved: string | null = null;

function readRaw(): string | null {
  if (unsaved !== null) return unsaved;
  try {
    return localStorage.getItem(REVIEW_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Always starts from what is stored now, so another tab's ratings are kept. */
function update(change: (schedule: ReviewSchedule) => ReviewSchedule) {
  const { schedule } = parseSchedule(readRaw());
  const next = change(schedule);
  if (next === schedule) return;
  const raw = serializeSchedule(next);
  try {
    localStorage.setItem(REVIEW_STORAGE_KEY, raw);
    unsaved = null;
  } catch {
    unsaved = raw;
  }
  listeners.forEach((listener) => listener());
}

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
  listeners.add(listener);
  window.addEventListener("storage", listener);
  const unsubscribe = subscribeReturn(listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
    unsubscribe();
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
  unsaved: boolean;
  enroll: (keys: readonly string[]) => void;
  unenroll: (key: string) => void;
  restore: (key: string, entry: ReviewEntry) => void;
  /** The days until the ayah returns, or null when the rating did not count. */
  rate: (key: string, rating: ReviewRating) => number | null;
}

const actions: Pick<ReviewState, "enroll" | "unenroll" | "restore" | "rate"> = {
  enroll: (keys) => update((schedule) => enroll(schedule, keys, today())),
  unenroll: (key) => update((schedule) => unenroll(schedule, key)),
  restore: (key, entry) => update((schedule) => restore(schedule, key, entry)),
  rate: (key, rating) => {
    let days: number | null = null;
    update((schedule) => {
      const result = rate(schedule, key, rating, today());
      if (result._tag !== "Rated") return schedule;
      days = result.intervalDays;
      return result.schedule;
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
  const parsed = useMemo(() => parseSchedule(raw), [raw]);
  return { ...parsed, ...actions, day, unsaved: unsaved !== null };
}

const DAY_FORMAT = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

export const formatDay = (day: string) => DAY_FORMAT.format(new Date(`${day}T00:00:00Z`));
