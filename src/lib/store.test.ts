import { beforeEach, describe, expect, it, vi } from "vitest";

// zustand/persist writes to localStorage; stub it for the node test env.
const memoryStorage = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => memoryStorage.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memoryStorage.set(key, value);
  },
  removeItem: (key: string) => {
    memoryStorage.delete(key);
  },
  clear: () => memoryStorage.clear(),
  key: (index: number) => [...memoryStorage.keys()][index] ?? null,
  get length() {
    return memoryStorage.size;
  },
});

import { normalizeTag, NOTE_MAX_LENGTH, matchesAyah } from "./notes";
import { sanitizePersistedState } from "./persistedState";
import { useQuranStore } from "./store";

function resetStore() {
  useQuranStore.setState({
    theme: "light",
    idTranslation: "id.indonesian",
    enTranslation: null,
    readingMode: "mushaf",
    bookmarks: [],
    notes: {},
    tags: {},
    lastViewed: null,
    readingLog: {},
    alKahfDismissedDay: null,
    location: null,
    sholatMethod: "Kemenag",
    audioAutoAdvance: true,
  });
  memoryStorage.clear();
}

describe("quran store", () => {
  beforeEach(resetStore);

  it("has light paper default and Kemenag prayer method", () => {
    const state = useQuranStore.getState();
    expect(state.theme).toBe("light");
    expect(state.idTranslation).toBe("id.indonesian");
    expect(state.enTranslation).toBeNull();
    expect(state.readingMode).toBe("mushaf");
    expect(state.sholatMethod).toBe("Kemenag");
    expect(state.audioAutoAdvance).toBe(true);
  });

  it("toggles bookmarks on and off", () => {
    const { toggleBookmark } = useQuranStore.getState();
    toggleBookmark(18, 10);
    expect(useQuranStore.getState().bookmarks).toEqual([
      { surah: 18, ayah: 10, createdAt: expect.any(Number) },
    ]);

    toggleBookmark(18, 10);
    expect(useQuranStore.getState().bookmarks).toEqual([]);
  });

  it("keeps bookmarks of different ayahs independently", () => {
    const { toggleBookmark } = useQuranStore.getState();
    toggleBookmark(1, 1);
    toggleBookmark(1, 2);
    toggleBookmark(2, 255);
    toggleBookmark(1, 2);
    expect(useQuranStore.getState().bookmarks.map((b) => `${b.surah}:${b.ayah}`)).toEqual([
      "1:1",
      "2:255",
    ]);
  });

  it("records last viewed ayah", () => {
    useQuranStore.getState().setLastViewed(2, 255);
    const lastViewed = useQuranStore.getState().lastViewed;
    expect(lastViewed?.surahNumber).toBe(2);
    expect(lastViewed?.ayahNumber).toBe(255);
  });

  it("logs ayah reads once per day and deduplicates", () => {
    const { logAyahRead } = useQuranStore.getState();
    logAyahRead(1, 1, "2026-08-07");
    logAyahRead(1, 1, "2026-08-07");
    logAyahRead(1, 2, "2026-08-07");
    expect(useQuranStore.getState().readingLog["2026-08-07"]).toEqual(["1:1", "1:2"]);
  });

  it("bounds the reading log to the last 14 days", () => {
    const { logAyahRead } = useQuranStore.getState();
    for (let i = 1; i <= 20; i += 1) {
      const day = `2026-07-${String(i).padStart(2, "0")}`;
      logAyahRead(1, i, day);
    }
    const keys = Object.keys(useQuranStore.getState().readingLog);
    expect(keys.length).toBe(14);
    expect(keys).toContain("2026-07-20");
    expect(keys).not.toContain("2026-07-01");
  });

  it("persists al-kahf dismissal for the day", () => {
    useQuranStore.getState().dismissAlKahf("2026-08-07");
    expect(useQuranStore.getState().alKahfDismissedDay).toBe("2026-08-07");
  });

  it("stores sholat location with timezone", () => {
    useQuranStore.getState().setLocation({
      label: "Kota Jakarta",
      latitude: -6.2,
      longitude: 106.82,
      timezone: "Asia/Jakarta",
    });
    expect(useQuranStore.getState().location?.timezone).toBe("Asia/Jakarta");
  });

  it("hides translations and restores the same ones", () => {
    useQuranStore.setState({ idTranslation: null, enTranslation: "en.asad" });
    useQuranStore.getState().toggleTranslations();
    expect(useQuranStore.getState()).toMatchObject({ idTranslation: null, enTranslation: null });
    useQuranStore.getState().toggleTranslations();
    expect(useQuranStore.getState()).toMatchObject({
      idTranslation: null,
      enTranslation: "en.asad",
    });
  });

  it("shows the default translation when none was hidden here", () => {
    useQuranStore.setState({ idTranslation: null, enTranslation: null, hiddenTranslations: null });
    useQuranStore.getState().toggleTranslations();
    expect(useQuranStore.getState().idTranslation).toBe("id.indonesian");
  });

  it("writes, caps and deletes a note", () => {
    const { setNote } = useQuranStore.getState();
    setNote(2, 255, "  Ayat Kursi  ");
    const first = useQuranStore.getState().notes["2:255"];
    expect(first).toEqual({ text: "Ayat Kursi", updatedAt: expect.any(Number) });
    setNote(2, 255, "Ayat Kursi");
    expect(useQuranStore.getState().notes["2:255"]).toBe(first);
    setNote(2, 255, `${"a".repeat(NOTE_MAX_LENGTH - 1)}🤲`);
    const capped = useQuranStore.getState().notes["2:255"];
    expect(capped.text).toBe("a".repeat(NOTE_MAX_LENGTH - 1));
    expect(capped.updatedAt).toBeGreaterThan(first.updatedAt);
    setNote(2, 255, "   ");
    expect(useQuranStore.getState().notes).toEqual({});
  });

  it("normalizes, deduplicates and caps tags", () => {
    const { setTags } = useQuranStore.getState();
    setTags(1, 1, [" Doa ", "doa", "DOA", "Hafalan   Pagi", ""]);
    expect(useQuranStore.getState().tags["1:1"]).toEqual(["doa", "hafalan pagi"]);
    setTags(
      1,
      2,
      Array.from({ length: 12 }, (_, index) => `t${index + 10}`),
    );
    expect(useQuranStore.getState().tags["1:2"]).toHaveLength(8);
    expect(normalizeTag("x".repeat(80))).toHaveLength(30);
    setTags(1, 1, []);
    expect(useQuranStore.getState().tags["1:1"]).toBeUndefined();
  });

  it("keeps the note and tags when the bookmark is removed", () => {
    const { toggleBookmark, setNote, setTags } = useQuranStore.getState();
    toggleBookmark(18, 10);
    setNote(18, 10, "Tadabbur");
    setTags(18, 10, ["doa"]);
    toggleBookmark(18, 10);
    expect(useQuranStore.getState().notes["18:10"].text).toBe("Tadabbur");
    expect(useQuranStore.getState().tags["18:10"]).toEqual(["doa"]);
  });

  it("loads state saved before notes existed without losing anything", async () => {
    const legacy = {
      theme: "dark",
      idTranslation: null,
      bookmarks: [{ surah: 2, ayah: 255, createdAt: 7 }],
    };
    memoryStorage.set("quran-store", JSON.stringify({ state: legacy, version: 0 }));
    await useQuranStore.persist.rehydrate();
    expect(useQuranStore.getState()).toMatchObject({ ...legacy, notes: {}, tags: {} });
  });

  it("drops only malformed notes and tags from storage", () => {
    const good = { text: "ok", updatedAt: 1 };
    const clean = sanitizePersistedState({
      notes: {
        "1:1": good,
        "1:8": good,
        x: good,
        "1:2": { text: 4, updatedAt: 1 },
        "1:3": { text: " ", updatedAt: 1 },
      },
      tags: { "1:1": ["Doa", 3, "doa"], "115:1": ["doa"], "1:2": "doa", "1:3": [] },
    });
    expect(clean).toEqual({ notes: { "1:1": good }, tags: { "1:1": ["doa"] } });
  });

  it("finds an ayah by note, tag, surah name or reference", () => {
    const entry = {
      surah: 2,
      ayah: 255,
      names: ["Al-Baqara", "Al-Baqarah"],
      note: "Penjagaan malam",
      tags: ["doa"],
    };
    for (const query of ["", "MALAM", "doa", "albaqarah 255", "2:255", "2:", "penjagaan baqara"]) {
      expect(matchesAyah(query, entry), query).toBe(true);
    }
    for (const query of ["2:25", "12:255", "subuh", "25 doa"]) {
      expect(matchesAyah(query, entry), query).toBe(false);
    }
  });
});
