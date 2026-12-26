import { describe, expect, it } from "vitest";

import { SURAH_INDEX } from "../data/surah-index";
import {
  buildSpotlight,
  randomAyahHref,
  randomSurahHref,
  type SpotlightContext,
} from "./spotlight";

const context: SpotlightContext = {
  index: [{ s: 2, a: 7, ar: "ختم الله", id: "allah telah mengunci", en: "allah has set a seal" }],
  theme: "light",
  readingMode: "mushaf",
  translationsVisible: true,
  supportAvailable: true,
  lastViewed: null,
  readingLog: {},
  bookmarks: [],
};

const outline = (query: string, overrides: Partial<SpotlightContext> = {}) =>
  Object.fromEntries(
    buildSpotlight(query, { ...context, ...overrides }).map((group) => [
      group.label,
      group.items.map((item) => item.title),
    ]),
  );

const first = (query: string, overrides: Partial<SpotlightContext> = {}) =>
  buildSpotlight(query, { ...context, ...overrides })[0]?.items[0];

describe("buildSpotlight", () => {
  it("starts with only the quick actions for a new reader", () => {
    expect(Object.keys(outline(""))).toEqual(["Aksi Cepat"]);
  });

  it("starts with recent reading and the newest bookmarks", () => {
    const start = outline("", {
      lastViewed: { surahNumber: 2, ayahNumber: 5, timestamp: 1 },
      readingLog: { "2026-12-24": ["36:1"], "2026-12-25": ["18:1", "18:2", "2:5"] },
      bookmarks: [
        { surah: 1, ayah: 1, createdAt: 1 },
        { surah: 112, ayah: 2, createdAt: 2 },
      ],
    });
    expect(start["Lompat Cepat"]).toEqual(["Lanjutkan membaca", "Al-Kahf 18:2", "Yaseen 36:1"]);
    expect(start.Penanda).toEqual(["Al-Ikhlaas 112:2", "Al-Faatiha 1:1"]);
  });

  it("puts exact references first", () => {
    expect(first("2:255")?.target).toEqual({ href: "/surah/2/?ayat=255" });
    expect(first("Al-Baqarah 282")?.target).toEqual({ href: "/surah/2/?ayat=282" });
    expect(first("juz 30")?.target).toEqual({ href: "/juz/30/" });
    expect(outline("18")["Lompat Cepat"]).toEqual(["18. Al-Kahf", "Juz 18"]);
    expect(outline("114")["Lompat Cepat"]).toEqual(["114. An-Naas"]);
  });

  it("finds actions by any of their words", () => {
    for (const [query, action] of [
      ["mushaf", "toggle-mode"],
      ["scroll", "toggle-mode"],
      ["tema", "toggle-theme"],
      ["gelap", "toggle-theme"],
      ["terjemah", "toggle-translation"],
      ["acak", "random-ayah"],
      ["surah acak", "random-surah"],
      ["sedekah", "support"],
    ]) {
      expect(first(query)?.target, query).toEqual({ action });
    }
  });

  it("names what each toggle will do", () => {
    expect(first("tema", { theme: "dark" })?.title).toBe("Aktifkan mode terang");
    expect(first("mushaf", { readingMode: "pager" })?.title).toBe("Ganti ke mode Mushaf");
    expect(first("terjemah", { translationsVisible: false })?.title).toBe("Tampilkan terjemahan");
  });

  it("does not offer support where it is unavailable", () => {
    expect(outline("sedekah", { supportAvailable: false })).toEqual({});
    expect(outline("", { supportAvailable: false })["Aksi Cepat"]).not.toContain(
      "Sedekah infrastruktur",
    );
  });

  it("searches verses, bookmarks and the last read ayah", () => {
    expect(outline("mengunci")).toEqual({ Ayat: ["Al-Baqara 2:7"] });
    expect(outline("mengunci", { index: null })).toEqual({});
    const bookmarks = [{ surah: 18, ayah: 10, createdAt: 1 }];
    expect(outline("kahf", { bookmarks }).Penanda).toEqual(["Al-Kahf 18:10"]);
    expect(outline("penanda", { bookmarks }).Penanda).toEqual(["Al-Kahf 18:10"]);
    const lastViewed = { surahNumber: 2, ayahNumber: 5, timestamp: 1 };
    expect(first("terakhir", { lastViewed })?.target).toEqual({ href: "/surah/2/?ayat=5" });
  });

  it("never repeats an id", () => {
    const lastViewed = { surahNumber: 2, ayahNumber: 5, timestamp: 1 };
    const bookmarks = [{ surah: 2, ayah: 7, createdAt: 1 }];
    for (const query of ["", "baqarah", "allah", "buka", "2"]) {
      const ids = buildSpotlight(query, { ...context, lastViewed, bookmarks }).flatMap((group) =>
        group.items.map((item) => item.id),
      );
      expect(new Set(ids).size, query).toBe(ids.length);
    }
  });
});

describe("random jumps", () => {
  it("cover the first and last ayah and surah", () => {
    expect(SURAH_INDEX.reduce((total, surah) => total + surah.numberOfAyahs, 0)).toBe(6236);
    expect(randomAyahHref(0)).toBe("/surah/1/?ayat=1");
    expect(randomAyahHref(7 / 6236)).toBe("/surah/2/?ayat=1");
    expect(randomAyahHref(0.999999)).toBe("/surah/114/?ayat=6");
    expect(randomSurahHref(0)).toBe("/surah/1/");
    expect(randomSurahHref(0.999999)).toBe("/surah/114/");
  });
});
