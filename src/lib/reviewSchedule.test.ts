import { describe, expect, it, vi } from "vitest";

import { addDays } from "./khatamPlanner";
import {
  enroll,
  intervalFor,
  parseSchedule,
  rate,
  readAyahText,
  restore,
  reviewQueue,
  serializeSchedule,
  today,
  unenroll,
  type ReviewRating,
  type ReviewSchedule,
} from "./reviewSchedule";

const DAY = "2026-12-31";
const marked = (...keys: string[]) => new Set(keys);

function rated(schedule: ReviewSchedule, key: string, rating: ReviewRating, day: string) {
  const result = rate(schedule, key, rating, day);
  if (result._tag !== "Rated") throw new Error(result._tag);
  return result;
}

describe("intervals", () => {
  it("climbs 1, 3, 7, 14, 30 with Lancar and stays at 30", () => {
    let schedule = enroll({}, ["1:1"], DAY);
    let day = DAY;
    const seen: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const result = rated(schedule, "1:1", "good", day);
      seen.push(result.intervalDays);
      schedule = result.schedule;
      day = schedule["1:1"].due;
    }
    expect(seen).toEqual([3, 7, 14, 30, 30, 30]);
  });

  it("skips a step with Hafal and resets with Ulangi", () => {
    const first = rated(enroll({}, ["1:1"], DAY), "1:1", "easy", DAY);
    expect(first.schedule["1:1"]).toEqual({ step: 2, due: addDays(DAY, 7), reviewed: DAY });
    const later = addDays(DAY, 7);
    const second = rated(first.schedule, "1:1", "easy", later);
    expect(second.intervalDays).toBe(30);
    const again = rated(second.schedule, "1:1", "again", addDays(later, 30));
    expect(again.schedule["1:1"]).toMatchObject({ step: 0, due: addDays(later, 31) });
  });

  it("labels the buttons of a new ayah 1, 3, 7", () => {
    expect((["again", "good", "easy"] as const).map((r) => intervalFor(0, r))).toEqual([1, 3, 7]);
    expect(intervalFor(4, "easy")).toBe(30);
  });
});

describe("days", () => {
  it("reads the local day from the injected clock", () => {
    expect(today(() => new Date(2026, 11, 31, 23, 59))).toBe("2026-12-31");
    expect(today(() => new Date(2027, 0, 1, 0, 1))).toBe("2027-01-01");
  });

  it("brings an ayah back when its day arrives, and keeps it due while missed", () => {
    const { schedule } = rated(enroll({}, ["2:255"], DAY), "2:255", "again", DAY);
    const bookmarks = marked("2:255");
    expect(reviewQueue(schedule, bookmarks, DAY)).toMatchObject({
      due: [],
      scheduled: 1,
      nextDay: "2027-01-01",
    });
    expect(reviewQueue(schedule, bookmarks, "2027-01-01").due).toHaveLength(1);
    expect(reviewQueue(schedule, bookmarks, "2027-03-01").due).toHaveLength(1);
    // Rated late, the next interval counts from the day of the rating.
    expect(rated(schedule, "2:255", "good", "2027-03-01").schedule["2:255"].due).toBe("2027-03-04");
  });

  it("orders the queue by longest waiting, then mushaf order", () => {
    let schedule = enroll({}, ["2:1", "1:2"], DAY);
    schedule = enroll(schedule, ["3:1"], addDays(DAY, -3));
    const queue = reviewQueue(schedule, marked("1:2", "2:1", "3:1"), DAY);
    expect(queue.due.map((item) => item.key)).toEqual(["3:1", "1:2", "2:1"]);
  });
});

describe("guards", () => {
  it("counts one rating per day", () => {
    const { schedule } = rated(enroll({}, ["1:1"], DAY), "1:1", "good", DAY);
    expect(rate(schedule, "1:1", "easy", DAY)).toEqual({ _tag: "AlreadyReviewed" });
    expect(rate(schedule, "1:1", "easy", addDays(DAY, 1))).toEqual({
      _tag: "NotDue",
      due: addDays(DAY, 3),
    });
    expect(rate(schedule, "1:2", "good", DAY)).toEqual({ _tag: "NotEnrolled" });
  });

  it("enrolls only real ayat and never resets progress", () => {
    const { schedule } = rated(enroll({}, ["1:1"], DAY), "1:1", "good", DAY);
    expect(enroll(schedule, ["1:1", "1:8", "115:1", "x"], addDays(DAY, 9))).toBe(schedule);
  });

  it("ignores an ayah whose bookmark is gone, and resumes it when it returns", () => {
    const schedule = enroll({}, ["1:1", "1:2"], DAY);
    expect(reviewQueue(schedule, marked("1:2"), DAY).due.map((i) => i.key)).toEqual(["1:2"]);
    expect(reviewQueue(schedule, marked(), DAY)).toEqual({ due: [], scheduled: 0, nextDay: null });
    expect(reviewQueue(schedule, marked("1:1", "1:2"), DAY).due).toHaveLength(2);
  });

  it("unenrolls and restores", () => {
    const schedule = enroll({}, ["1:1"], DAY);
    const removed = unenroll(schedule, "1:1");
    expect(removed).toEqual({});
    expect(restore(removed, "1:1", schedule["1:1"])).toEqual(schedule);
    expect(restore(schedule, "1:1", { step: 4, due: DAY, reviewed: DAY })).toBe(schedule);
  });
});

describe("saved schedule", () => {
  it("round-trips", () => {
    const schedule = enroll({}, ["1:1", "114:6"], DAY);
    expect(parseSchedule(serializeSchedule(schedule))).toEqual({ schedule, issue: null });
    expect(parseSchedule(null)).toEqual({ schedule: {}, issue: null });
  });

  it("keeps the valid entries of a damaged one", () => {
    const good = { step: 1, due: DAY, reviewed: null };
    const raw = JSON.stringify({
      version: 1,
      entries: {
        "1:1": good,
        "1:99": good,
        "1:2": { ...good, step: 7 },
        "1:3": { ...good, due: "2026-02-30" },
        "1:4": { ...good, due: "9999-99-99" },
        "1:5": { ...good, reviewed: 4 },
        "1:6": null,
      },
    });
    expect(parseSchedule(raw)).toEqual({
      schedule: { "1:1": good },
      issue: { _tag: "InvalidEntries", count: 6 },
    });
  });

  it.each(["{", "null", "[]", '{"entries":[]}', '"text"'])("survives %s", (raw) => {
    expect(parseSchedule(raw)).toEqual({ schedule: {}, issue: { _tag: "Unreadable" } });
  });

  it("stores nothing but the ayah, step and days", () => {
    const saved = serializeSchedule(rated(enroll({}, ["1:1"], DAY), "1:1", "easy", DAY).schedule);
    expect(JSON.parse(saved)).toEqual({
      version: 1,
      entries: { "1:1": { step: 2, due: "2027-01-07", reviewed: DAY } },
    });
  });

  it("never writes to storage, so reading and Khatam state stay as they are", () => {
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { setItem, getItem: () => null, removeItem: setItem });
    rated(enroll({}, ["1:1"], DAY), "1:1", "good", DAY);
    expect(setItem).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("card text", () => {
  const surah = {
    ayahs: [{ numberInSurah: 2, text: "نص", translationId: "id", translationEn: "en" }],
  };

  it("reads the asked ayah and rejects other shapes", () => {
    expect(readAyahText(surah, 2)).toMatchObject({ text: "نص", translations: {} });
    expect(readAyahText(surah, 3)).toBeNull();
    expect(readAyahText({ ayahs: [{ numberInSurah: 2, text: 5 }] }, 2)).toBeNull();
    expect(readAyahText("<html>", 2)).toBeNull();
  });
});
