import { describe, expect, it } from "vitest";

import { createRepeat } from "./audioRepeat";
import {
  createSleepTimer,
  formatRemaining,
  hasExpired,
  loadSpeed,
  remainingMs,
  saveSpeed,
  SLEEP_OFF,
  SPEED_STORAGE_KEY,
  transitionAfterAyah,
} from "./audioTimer";

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

describe("playback speed", () => {
  it("persists each offered speed", () => {
    const storage = memoryStorage();
    for (const speed of [0.75, 1.25, 1] as const) {
      saveSpeed(storage, speed);
      expect(loadSpeed(storage)).toBe(speed);
    }
    expect([...storage.items.keys()]).toEqual([SPEED_STORAGE_KEY]);
  });

  it("falls back to normal speed for missing, unknown or blocked storage", () => {
    const storage = memoryStorage();
    expect(loadSpeed(storage)).toBe(1);
    storage.setItem(SPEED_STORAGE_KEY, "4");
    expect(loadSpeed(storage)).toBe(1);
    expect(loadSpeed(undefined)).toBe(1);
    const blocked = () => {
      throw new Error("blocked");
    };
    expect(loadSpeed({ getItem: blocked })).toBe(1);
    expect(() => saveSpeed({ setItem: blocked }, 0.75)).not.toThrow();
  });
});

describe("sleep timer deadline", () => {
  it("counts down from an absolute deadline, however late it is read", () => {
    const timer = createSleepTimer("15m", 1_000);
    expect(timer.endsAt).toBe(901_000);
    expect(remainingMs(timer, 61_000)).toBe(840_000);
    expect(hasExpired(timer, 900_999)).toBe(false);
    expect(hasExpired(timer, 901_000)).toBe(true);
    expect(remainingMs(timer, 5_000_000)).toBe(0);
    expect(createSleepTimer("30m", 0).endsAt).toBe(1_800_000);
    expect(createSleepTimer("60m", 0).endsAt).toBe(3_600_000);
  });

  it("has no deadline when off or waiting for the end of the ayah", () => {
    for (const timer of [SLEEP_OFF, createSleepTimer("end-of-ayah", 5)]) {
      expect(timer.endsAt).toBeNull();
      expect(hasExpired(timer, Number.MAX_SAFE_INTEGER)).toBe(false);
    }
  });

  it("formats the time left, rounding up", () => {
    expect(formatRemaining(3_600_000)).toBe("60:00");
    expect(formatRemaining(899_001)).toBe("15:00");
    expect(formatRemaining(59_000)).toBe("0:59");
    expect(formatRemaining(0)).toBe("0:00");
  });
});

describe("sleep timer at the end of an ayah", () => {
  const repeat = createRepeat(2, 3, "infinite", 7);

  it("stops at the end of the current ayah", () => {
    const timer = createSleepTimer("end-of-ayah", 0);
    expect(transitionAfterAyah(timer, 0, 1, null, true, 7)).toEqual({ action: "stop" });
  });

  it("overrides Murajaah repeat once expired or set to end of ayah", () => {
    const stop = { action: "stop" };
    const timer = createSleepTimer("15m", 0);
    expect(transitionAfterAyah(timer, 900_000, 3, repeat, false, 7)).toEqual(stop);
    expect(transitionAfterAyah(createSleepTimer("end-of-ayah", 0), 0, 3, repeat, false, 7)).toEqual(
      stop,
    );
  });

  it("leaves repeat and auto-advance alone until then", () => {
    const timer = createSleepTimer("15m", 0);
    expect(transitionAfterAyah(timer, 899_999, 3, repeat, false, 7)).toEqual({
      action: "play",
      ayah: 2,
      nextLoop: 2,
    });
    expect(transitionAfterAyah(SLEEP_OFF, 0, 1, null, true, 7)).toEqual({
      action: "play",
      ayah: 2,
      nextLoop: 1,
    });
  });
});
