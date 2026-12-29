import { describe, expect, it } from "vitest";

import { currentKhatamView, isKhatams, markAyahRead, startNextKhatam } from "./khatam";
import { sanitizePersistedState } from "./persistedState";
import { createSyncSettings, EMPTY_SHADOW } from "./syncSettings";

describe("khatam", () => {
  it("joins neighbouring ayat, also across surahs", () => {
    let khatams = markAyahRead({}, { surah: 1, ayah: 7 });
    khatams = markAyahRead(khatams, { surah: 2, ayah: 1 });
    expect(khatams).toEqual({ "1": [[7, 8]] });
    expect(markAyahRead(khatams, { surah: 1, ayah: 7 })).toBe(khatams);
    expect(markAyahRead(khatams, { surah: 1, ayah: 99 })).toBe(khatams);
  });

  it("counts towards the newest cycle", () => {
    const khatams = startNextKhatam(markAyahRead({}, { surah: 1, ayah: 1 }));
    expect(markAyahRead(khatams, { surah: 1, ayah: 2 })).toEqual({ "1": [[1, 1]], "2": [[2, 2]] });
    expect(currentKhatamView({})).toBeNull();
    expect(currentKhatamView({ "1": [[1, 6236]] })).toMatchObject({ complete: true });
  });

  it("drops malformed saved progress", () => {
    expect(isKhatams({ "1": [[5, 2]] })).toBe(false);
    expect(sanitizePersistedState({ khatams: { "0": [] } })).toEqual({});
    expect(sanitizePersistedState({ khatams: { "1": [[1, 7]] } })).toEqual({
      khatams: { "1": [[1, 7]] },
    });
  });
});

describe("sync settings", () => {
  it("survives a restart and ignores malformed fields", () => {
    const entries = new Map<string, string>();
    const storage = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
    };
    const settings = createSyncSettings(storage);
    settings.update({ enabled: true, shadow: { ...EMPTY_SHADOW, bookmarks: { "2:255": 1 } } });
    expect(createSyncSettings(storage).get()).toEqual(settings.get());

    entries.set("quran-sync", JSON.stringify({ enabled: true, shadow: { bookmarks: 3 }, x: 1 }));
    expect(createSyncSettings(storage).get()).toMatchObject({
      enabled: true,
      shadow: EMPTY_SHADOW,
    });
    entries.set("quran-sync", "{");
    expect(createSyncSettings(storage).get().enabled).toBe(false);
  });
});
