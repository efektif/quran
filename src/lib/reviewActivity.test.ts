import { describe, expect, it } from "vitest";

import { addDays } from "./khatamPlanner";
import {
  ACTIVITY_LIMIT,
  ACTIVITY_STORAGE_KEY,
  createActivityLog,
  parseActivity,
  reviewedDays,
  summarizeActivity,
} from "./reviewActivity";
import type { ReviewSchedule } from "./reviewSchedule";

const TODAY = "2026-12-31";
const ago = (days: number) => addDays(TODAY, -days);
const reviewed = (...days: (string | null)[]): ReviewSchedule =>
  Object.fromEntries(
    days.map((day, index) => [`2:${index + 1}`, { step: 1, due: TODAY, reviewed: day }]),
  );
const streak = (log: string[], schedule: ReviewSchedule = {}, today = TODAY) =>
  summarizeActivity(log, schedule, today).streak;

/** A localStorage stand-in that can be made full or blocked. */
function fakeStorage(initial: string | null = null) {
  const items = new Map<string, string>();
  if (initial !== null) items.set(ACTIVITY_STORAGE_KEY, initial);
  const state = { full: false, blocked: false, writes: 0, items };
  const storage = () => {
    if (state.blocked) throw new Error("SecurityError");
    return {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (state.full) throw new Error("QuotaExceededError");
        state.writes += 1;
        items.set(key, value);
      },
    };
  };
  return { state, log: createActivityLog(storage) };
}

describe("parseActivity", () => {
  it("is empty for nothing and for corrupt values", () => {
    for (const raw of [null, "", "{broken", "null", "7", '"2026-12-31"', '{"days":[]}']) {
      expect(parseActivity(raw)).toEqual([]);
    }
  });

  it("keeps real days only, once each, oldest first", () => {
    const raw = JSON.stringify([
      TODAY,
      "2026-02-30",
      "2026-13-01",
      "31-12-2026",
      "2026-12-31T00:00:00Z",
      null,
      20261231,
      ago(1),
      TODAY,
    ]);
    expect(parseActivity(raw)).toEqual([ago(1), TODAY]);
  });

  it(`keeps the newest ${ACTIVITY_LIMIT} days`, () => {
    const days = Array.from({ length: ACTIVITY_LIMIT + 25 }, (_, index) => ago(index));
    const parsed = parseActivity(JSON.stringify(days));
    expect(parsed).toHaveLength(ACTIVITY_LIMIT);
    expect(parsed[0]).toBe(ago(ACTIVITY_LIMIT - 1));
    expect(parsed.at(-1)).toBe(TODAY);
  });
});

describe("streak", () => {
  it("is zero with no activity", () => {
    expect(streak([])).toBe(0);
  });

  it("counts through today", () => {
    expect(streak([ago(2), ago(1), TODAY])).toBe(3);
  });

  it("is not broken by a today that is still open", () => {
    expect(streak([ago(3), ago(2), ago(1)])).toBe(3);
  });

  it("ends after a whole missed day, and stops at a gap", () => {
    expect(streak([ago(3), ago(2)])).toBe(0);
    expect(streak([ago(5), ago(4), ago(2), ago(1), TODAY])).toBe(3);
  });

  it("ignores days after today", () => {
    expect(streak([addDays(TODAY, 1), addDays(TODAY, 2)])).toBe(0);
  });

  it("runs across a month and a year", () => {
    expect(streak(["2026-12-31", "2027-01-01"], {}, "2027-01-01")).toBe(2);
    expect(streak(["2027-02-28", "2027-03-01"], {}, "2027-03-01")).toBe(2);
  });

  it("merges the log with the schedule's reviewed days", () => {
    const schedule = reviewed(ago(2), null, TODAY, TODAY);
    expect(reviewedDays(schedule)).toEqual([ago(2), TODAY, TODAY]);
    // Existing readers have no log yet.
    expect(streak([], reviewed(ago(1), ago(2)))).toBe(2);
    expect(streak([ago(3), ago(1)], schedule)).toBe(4);
  });
});

describe("week", () => {
  it("lists the last seven local days, oldest first", () => {
    const { week } = summarizeActivity([ago(7), ago(6), ago(1)], reviewed(ago(3)), TODAY);
    expect(week.map((day) => day.date)).toEqual([6, 5, 4, 3, 2, 1, 0].map(ago));
    expect(week.map((day) => day.done)).toEqual([true, false, false, true, false, true, false]);
    expect(week.filter((day) => day.isToday)).toEqual([
      { date: TODAY, done: false, isToday: true },
    ]);
  });

  it("is empty while the day is unknown", () => {
    expect(summarizeActivity([TODAY], reviewed(TODAY), "")).toEqual({ streak: 0, week: [] });
  });
});

describe("activity log storage", () => {
  it("starts empty, then saves dates only", () => {
    const { state, log } = fakeStorage();
    expect(log.read()).toBeNull();
    log.record([]);
    expect(state.items.size).toBe(0);
    log.record([TODAY]);
    log.record([ago(1), TODAY]);
    expect(state.items.get(ACTIVITY_STORAGE_KEY)).toBe(JSON.stringify([ago(1), TODAY]));
  });

  it("does not write when nothing changes", () => {
    const { state, log } = fakeStorage(JSON.stringify([TODAY]));
    log.record([TODAY]);
    expect(state.writes).toBe(0);
  });

  it("replaces a corrupt value", () => {
    const { log } = fakeStorage("{broken");
    log.record([TODAY]);
    expect(parseActivity(log.read())).toEqual([TODAY]);
  });

  it("stays capped as it grows", () => {
    const full = Array.from({ length: ACTIVITY_LIMIT }, (_, index) => ago(index + 1));
    const { log } = fakeStorage(JSON.stringify(full));
    log.record([TODAY]);
    const days = parseActivity(log.read());
    expect(days).toHaveLength(ACTIVITY_LIMIT);
    expect(days.at(-1)).toBe(TODAY);
    expect(days).not.toContain(ago(ACTIVITY_LIMIT));
  });

  it("holds days in memory while storage is full, then saves them", () => {
    const { state, log } = fakeStorage(JSON.stringify([ago(2)]));
    state.full = true;
    expect(() => log.record([ago(1)])).not.toThrow();
    expect(parseActivity(log.read())).toEqual([ago(2), ago(1)]);

    state.full = false;
    log.record([TODAY]);
    expect(state.items.get(ACTIVITY_STORAGE_KEY)).toBe(JSON.stringify([ago(2), ago(1), TODAY]));
  });

  it("never throws while storage is blocked", () => {
    const { state, log } = fakeStorage();
    state.blocked = true;
    expect(log.read()).toBeNull();
    expect(() => log.record([TODAY])).not.toThrow();
    expect(parseActivity(log.read())).toEqual([TODAY]);
  });
});
