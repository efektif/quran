import { describe, expect, it } from "vitest";

import {
  countsTowardKhatam,
  createRepeat,
  nextAyahOnEnded,
  reduceRepeat,
  repeatCaption,
  type RepeatConfig,
} from "./audioRepeat";
import { advanceByReading, createPlan, pageStart, type KhatamPlan } from "./khatamPlanner";

/** Plays on from the range start until it stops (or `limit` ayat). */
function playThrough(start: RepeatConfig, total: number, limit = 50) {
  let repeat = start;
  let ayah = repeat.startAyah;
  const heard = [ayah];
  while (heard.length < limit) {
    const next = nextAyahOnEnded(ayah, repeat, false, total);
    if (next.action === "stop") break;
    ayah = next.ayah;
    repeat = { ...repeat, currentLoop: next.nextLoop };
    heard.push(ayah);
  }
  return { heard, repeat };
}

describe("createRepeat", () => {
  it("keeps the range inside the surah and in order", () => {
    expect(createRepeat(3, 7, 3, 10)).toEqual({
      startAyah: 3,
      endAyah: 7,
      targetLoops: 3,
      currentLoop: 1,
    });
    expect(createRepeat(7, 3, 2, 10)).toMatchObject({ startAyah: 3, endAyah: 7 });
    expect(createRepeat(0, 99, 2, 10)).toMatchObject({ startAyah: 1, endAyah: 10 });
    expect(createRepeat(Number.NaN, -4, 0, 10)).toMatchObject({
      startAyah: 1,
      endAyah: 1,
      targetLoops: 1,
    });
  });
});

describe("nextAyahOnEnded", () => {
  it("follows auto-advance when there is no range", () => {
    expect(nextAyahOnEnded(3, null, true, 7)).toEqual({ action: "play", ayah: 4, nextLoop: 1 });
    expect(nextAyahOnEnded(3, null, false, 7)).toEqual({ action: "stop" });
    expect(nextAyahOnEnded(7, null, true, 7)).toEqual({ action: "stop" });
  });

  it("repeats a single ayah", () => {
    expect(playThrough(createRepeat(4, 4, 3, 7), 7).heard).toEqual([4, 4, 4]);
  });

  it("wraps from the end of the range to its start", () => {
    const repeat = createRepeat(3, 5, 2, 7);
    expect(nextAyahOnEnded(5, repeat, false, 7)).toEqual({ action: "play", ayah: 3, nextLoop: 2 });
  });

  it("stops after the last pass, whatever auto-advance says", () => {
    const { heard, repeat } = playThrough(createRepeat(3, 5, 3, 7), 7);
    expect(heard).toEqual([3, 4, 5, 3, 4, 5, 3, 4, 5]);
    expect(nextAyahOnEnded(5, repeat, true, 7)).toEqual({ action: "stop" });
  });

  it("never stops an infinite range", () => {
    const { heard, repeat } = playThrough(createRepeat(1, 2, "infinite", 7), 7, 41);
    expect(heard).toHaveLength(41);
    expect(repeat.currentLoop).toBe(21);
    expect(repeatCaption(repeat)).toBe("Ayat 1–2 · 21/∞");
  });
});

describe("reduceRepeat", () => {
  const second = { ...createRepeat(3, 5, 3, 7), currentLoop: 2 };

  it("ends on stop and on a surah switch", () => {
    expect(reduceRepeat(second, { type: "stop" })).toBeNull();
    expect(reduceRepeat(second, { type: "surah" })).toBeNull();
  });

  it("keeps the pass count on retry and jumps inside the range", () => {
    expect(reduceRepeat(second, { type: "play", ayah: 4 })).toBe(second);
  });

  it("ends when an ayah outside the range is played", () => {
    expect(reduceRepeat(second, { type: "play", ayah: 6 })).toBeNull();
    expect(reduceRepeat(null, { type: "play", ayah: 4 })).toBeNull();
  });
});

describe("Khatam Planner", () => {
  // The last ayah of page 1, the first of page 2 and the first of page 3.
  const second = pageStart(2);
  const positions = [{ surah: 1, ayah: 7 }, second, pageStart(3)];

  function listen(repeat: RepeatConfig | null): KhatamPlan {
    let plan = createPlan({ targetDays: 30, today: "2026-01-01", now: 1 });
    for (let loop = 0; loop < 5; loop += 1) {
      for (let index = 1; index < positions.length; index += 1) {
        if (!countsTowardKhatam(repeat)) continue;
        plan = advanceByReading(plan, positions[index - 1], positions[index], "2026-01-01");
      }
    }
    return plan;
  }

  it("does not count pages heard while repeating", () => {
    expect(listen(createRepeat(1, 20, "infinite", 286)).currentPage).toBe(0);
  });

  it("still counts the same movement outside Murajaah", () => {
    expect(listen(null).currentPage).toBe(2);
  });
});
