import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createStore } from "zustand/vanilla";

import { JUZ_START_PAGES, PAGE_FIRST_AYAH } from "../data/mushaf-pages";
import {
  advanceByReading,
  createPlan,
  isKhatamPlan,
  juzEndPage,
  mergePlans,
  pageOfAyah,
  pageStart,
  pausePlan,
  recordUpTo,
  removePlan,
  resetPlan,
  resumePlan,
  setCurrentPage,
  summarizePlan,
  updatePlan,
} from "./khatamPlanner";
import { sanitizePersistedState } from "./persistedState";
import { createQuranState } from "./store";

const DAY1 = "2026-12-01";
const make = (targetDays = 30) => createPlan({ targetDays, today: DAY1, now: 1_000, id: "plan-1" });

describe("mushaf pages", () => {
  it("matches the generated Quran data", () => {
    const first = new Map<number, number>();
    const juz = new Map<number, number>();
    for (let surah = 1; surah <= 114; surah += 1) {
      const { ayahs } = JSON.parse(readFileSync(`public/data/surah/${surah}.json`, "utf8")) as {
        ayahs: { number: number; page: number; juz: number }[];
      };
      for (const ayah of ayahs) {
        if (!first.has(ayah.page)) first.set(ayah.page, ayah.number);
        if (!juz.has(ayah.juz)) juz.set(ayah.juz, ayah.page);
      }
    }
    expect([...first.values()]).toEqual(PAGE_FIRST_AYAH);
    expect([...juz.values()]).toEqual(JUZ_START_PAGES);
  });

  it("maps ayat and pages both ways", () => {
    expect(pageOfAyah({ surah: 1, ayah: 7 })).toBe(1);
    expect(pageOfAyah({ surah: 2, ayah: 1 })).toBe(2);
    expect(pageOfAyah({ surah: 114, ayah: 6 })).toBe(604);
    expect(pageStart(22)).toEqual({ surah: 2, ayah: 142 });
    expect([juzEndPage(1), juzEndPage(30)]).toEqual([21, 604]);
  });
});

describe("khatam planner", () => {
  it("starts with the baseline pace", () => {
    expect(summarizePlan(make(30), DAY1)).toMatchObject({
      pagesPerDay: 21,
      baselinePagesPerDay: 21,
      pagesRead: 0,
      percentComplete: 0,
      status: "on-track",
      todayTargetPage: 21,
      isTodayComplete: false,
      estimatedFinishDate: "2026-12-30",
      currentStreakDays: 0,
    });
    expect(summarizePlan(make(60), DAY1).pagesPerDay).toBe(11);
    expect(summarizePlan(make(90), DAY1).pagesPerDay).toBe(7);
  });

  it("keeps today's target steady while reading and never lowers progress", () => {
    let plan = recordUpTo(make(), 10, DAY1);
    expect(summarizePlan(plan, DAY1)).toMatchObject({
      todayPagesRead: 10,
      pagesPerDay: 21,
      todayTargetPage: 21,
      isTodayComplete: false,
    });
    expect(recordUpTo(plan, 4, DAY1)).toBe(plan);
    plan = recordUpTo(plan, 21, DAY1);
    expect(summarizePlan(plan, DAY1)).toMatchObject({ isTodayComplete: true, status: "on-track" });
    expect(recordUpTo(plan, 9_999, DAY1).currentPage).toBe(604);
  });

  it("reports ahead and behind, and spreads what is left over the days left", () => {
    expect(summarizePlan(recordUpTo(make(), 30, DAY1), DAY1)).toMatchObject({
      status: "ahead",
      statusPages: 9,
      expectedPageByToday: 21,
    });
    const late = summarizePlan(make(), "2026-12-03");
    expect(late).toMatchObject({ status: "behind", statusPages: 41, day: 3, pagesPerDay: 22 });
    // Past the target date, everything left is due.
    expect(summarizePlan(make(), "2027-01-15").pagesPerDay).toBe(604);
  });

  it("estimates the finish date from the pace so far", () => {
    // A few pages into the first day is not a pace yet.
    expect(summarizePlan(recordUpTo(make(), 1, DAY1), DAY1).estimatedFinishDate).toBe("2026-12-30");
    const fast = recordUpTo(make(), 302, DAY1);
    expect(summarizePlan(fast, DAY1).estimatedFinishDate).toBe("2026-12-02");
    const done = recordUpTo(fast, 604, "2026-12-02");
    expect(summarizePlan(done, "2026-12-09")).toMatchObject({
      complete: true,
      isTodayComplete: true,
      percentComplete: 100,
      pagesPerDay: 0,
      estimatedFinishDate: "2026-12-02",
    });
  });

  it("counts a streak that today has not broken yet", () => {
    let plan = recordUpTo(make(), 5, DAY1);
    plan = recordUpTo(plan, 9, "2026-12-02");
    expect(summarizePlan(plan, "2026-12-02").currentStreakDays).toBe(2);
    expect(summarizePlan(plan, "2026-12-03").currentStreakDays).toBe(2);
    expect(summarizePlan(plan, "2026-12-04").currentStreakDays).toBe(0);
  });

  it("pauses without falling behind, then resets and removes", () => {
    const plan = recordUpTo(make(), 21, DAY1);
    const paused = pausePlan(plan, "2026-12-02", 2_000);
    expect(summarizePlan(paused, "2026-12-20")).toMatchObject({ paused: true, day: 2 });
    expect(recordUpTo(paused, 40, "2026-12-20")).toBe(paused);
    const resumed = resumePlan(paused, "2026-12-20", 3_000);
    expect(resumed.startDate).toBe("2026-12-19");
    expect(summarizePlan(resumed, "2026-12-20")).toMatchObject({ day: 2, status: "on-track" });

    const again = resetPlan(plan, "2026-12-05", 500);
    expect(again).toMatchObject({ currentPage: 0, dailyLog: {}, startDate: "2026-12-05" });
    expect(mergePlans(plan, again)).toEqual(again);
    const removed = removePlan(plan, 2_000);
    expect(mergePlans(removed, recordUpTo(plan, 30, DAY1))?.deleted).toBe(true);
  });

  it("renames an automatic title with the target", () => {
    expect(updatePlan(make(), { targetDays: 45 }, 2_000)).toMatchObject({
      title: "Khatam 45 hari",
      targetDays: 45,
    });
  });

  it("corrects a mistaken tap, and merging keeps the correction", () => {
    const plan = recordUpTo(recordUpTo(make(), 5, DAY1), 25, "2026-12-02");
    const fixed = setCurrentPage(plan, 8, "2026-12-02");
    expect(fixed).toMatchObject({ currentPage: 8, dailyLog: { [DAY1]: 5, "2026-12-02": 3 } });
    expect(mergePlans(plan, fixed)).toEqual(mergePlans(fixed, plan));
    expect(mergePlans(plan, fixed)?.currentPage).toBe(8);
  });

  it("merges two copies the same way in either order", () => {
    const a = recordUpTo(make(), 10, DAY1);
    const b = updatePlan(recordUpTo(make(), 4, "2026-12-02"), { targetDays: 60 }, 5_000);
    const merged = mergePlans(a, b);
    expect(merged).toEqual(mergePlans(b, a));
    expect(merged).toMatchObject({
      currentPage: 10,
      targetDays: 60,
      dailyLog: { [DAY1]: 10, "2026-12-02": 4 },
    });
    expect(mergePlans(null, a)).toBe(a);
  });

  it("advances only when reading on from the next unread page", () => {
    const plan = make();
    const at = (page: number) => pageStart(page);
    expect(advanceByReading(plan, at(1), at(2), DAY1).currentPage).toBe(1);
    // A jump, going back, or staying on the page counts nothing.
    expect(advanceByReading(plan, at(1), at(50), DAY1)).toBe(plan);
    expect(advanceByReading(plan, at(50), at(51), DAY1)).toBe(plan);
    expect(advanceByReading(plan, at(2), at(1), DAY1)).toBe(plan);
    expect(advanceByReading(plan, at(1), at(1), DAY1)).toBe(plan);
  });

  it("auto-advance in the store is opt-in", () => {
    const store = createStore(createQuranState);
    store.getState().setKhatamPlan(make());
    store.getState().trackKhatamPlan(pageStart(1), pageStart(2), DAY1);
    expect(store.getState().khatamPlan?.currentPage).toBe(0);
    store.getState().setKhatamAutoAdvance(true);
    store.getState().trackKhatamPlan(pageStart(1), pageStart(2), DAY1);
    expect(store.getState().khatamPlan?.currentPage).toBe(1);
  });

  it("keeps a valid saved plan and drops a malformed one", () => {
    const plan = recordUpTo(make(), 3, DAY1);
    expect(isKhatamPlan(plan)).toBe(true);
    expect(sanitizePersistedState({ khatamPlan: plan })).toEqual({ khatamPlan: plan });
    expect(sanitizePersistedState({ khatamPlan: { ...plan, currentPage: 700 } })).toEqual({});
    expect(sanitizePersistedState({ theme: "dark" })).toEqual({ theme: "dark" });
  });
});
