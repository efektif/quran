/*
 * Murajaah streak: the local days this device saw a rating. Dates only, in its
 * own localStorage key, deliberately left out of sync and backups (older
 * versions reject a backup with fields they do not know).
 */

import { addDays } from "./khatamPlanner";
import { isDay, type ReviewSchedule } from "./reviewSchedule";

export const ACTIVITY_STORAGE_KEY = "quran-review-activity";
export const ACTIVITY_LIMIT = 400;

/** Real days only, once each, oldest first, keeping the newest `ACTIVITY_LIMIT`. */
function normalizeDays(values: readonly unknown[]): string[] {
  return [...new Set(values.filter(isDay))].sort().slice(-ACTIVITY_LIMIT);
}

/** Anything unreadable is an empty log, never an error. */
export function parseActivity(raw: string | null): string[] {
  if (raw === null) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? normalizeDays(value) : [];
  } catch {
    return [];
  }
}

/** The days the schedule itself remembers: only the latest one of each ayah. */
export function reviewedDays(schedule: ReviewSchedule): string[] {
  return Object.values(schedule).flatMap((entry) =>
    entry.reviewed === null ? [] : [entry.reviewed],
  );
}

export interface ActivityDay {
  date: string;
  done: boolean;
  isToday: boolean;
}

export interface ActivitySummary {
  /** Consecutive days up to today, or up to yesterday while today is still open. */
  streak: number;
  /** The last seven days, oldest first; empty while the day is unknown. */
  week: ActivityDay[];
}

export function summarizeActivity(
  log: readonly string[],
  schedule: ReviewSchedule,
  today: string,
): ActivitySummary {
  if (today === "") return { streak: 0, week: [] };
  const done = new Set([...log, ...reviewedDays(schedule)]);
  let streak = 0;
  let day = done.has(today) ? today : addDays(today, -1);
  while (done.has(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(today, index - 6);
    return { date, done: done.has(date), isToday: date === today };
  });
  return { streak, week };
}

export interface ActivityLog {
  /** The saved JSON, or what could not be saved. */
  read(): string | null;
  /** Adds days. Never throws, so a full or blocked storage cannot stop a rating. */
  record(days: readonly string[]): void;
}

export function createActivityLog(
  storage: () => Pick<Storage, "getItem" | "setItem">,
): ActivityLog {
  /** Held here when storage is blocked or full. */
  let unsaved: string | null = null;
  const stored = () => {
    try {
      return storage().getItem(ACTIVITY_STORAGE_KEY);
    } catch {
      return null;
    }
  };
  return {
    read: () => unsaved ?? stored(),
    record(days) {
      if (days.length === 0) return;
      const saved = stored();
      const next = JSON.stringify(
        normalizeDays([...parseActivity(saved), ...parseActivity(unsaved), ...days]),
      );
      if (next === saved) {
        unsaved = null;
        return;
      }
      try {
        storage().setItem(ACTIVITY_STORAGE_KEY, next);
        unsaved = null;
      } catch {
        unsaved = next;
      }
    },
  };
}
