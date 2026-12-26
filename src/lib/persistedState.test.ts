import { describe, expect, it } from "vitest";

import { sanitizePersistedState } from "./persistedState";

describe("sanitizePersistedState", () => {
  it("returns nothing for non-object payloads", () => {
    for (const value of [null, undefined, "x", 1, []]) {
      expect(sanitizePersistedState(value)).toEqual({});
    }
  });

  it("keeps valid fields and drops malformed or unknown ones", () => {
    expect(
      sanitizePersistedState({
        theme: "neon",
        readingMode: "pager",
        idTranslation: "id.unknown",
        enTranslation: null,
        sholatMethod: "Nope",
        lastViewed: { surahNumber: 999, ayahNumber: 1, timestamp: 1 },
        setTheme: "not a function",
      }),
    ).toEqual({ readingMode: "pager", enTranslation: null });
  });

  it("keeps hidden translations only when there is one to restore", () => {
    const hiddenTranslations = { id: null, en: "en.sahih" };
    expect(sanitizePersistedState({ hiddenTranslations })).toEqual({ hiddenTranslations });
    for (const bad of [{ id: null, en: null }, { id: "x", en: null }, "id.indonesian"]) {
      expect(sanitizePersistedState({ hiddenTranslations: bad })).toEqual({});
    }
  });

  it("filters bad bookmarks without losing the good ones", () => {
    const good = { surah: 18, ayah: 3, createdAt: 1 };
    expect(
      sanitizePersistedState({ bookmarks: [good, null, { surah: "18", ayah: 3 }] }).bookmarks,
    ).toEqual([good]);
  });

  it("filters the reading log by day key and ayah key", () => {
    expect(
      sanitizePersistedState({ readingLog: { "2026-12-25": ["2:255", 4], junk: ["1:1"] } })
        .readingLog,
    ).toEqual({ "2026-12-25": ["2:255"] });
  });

  it("rejects a location with an unknown timezone", () => {
    const location = { label: "X", latitude: -6, longitude: 106, timezone: "Asia/Jakarta" };
    expect(sanitizePersistedState({ location })).toEqual({ location });
    expect(sanitizePersistedState({ location: { ...location, timezone: "Mars/Base" } })).toEqual(
      {},
    );
  });
});
