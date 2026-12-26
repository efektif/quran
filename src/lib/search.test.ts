import { SURAH_INDEX } from "../data/surah-index";
import { SURAH_NAMES_ID } from "../data/surah-names-id";
import { describe, expect, it } from "vitest";

import {
  filterSearchIndex,
  findOutOfRangeSurah,
  makeSnippet,
  matchJuz,
  matchSurahs,
} from "./search";
import type { SearchIndexEntry } from "./types";

const entries: SearchIndexEntry[] = [
  {
    s: 1,
    a: 1,
    ar: "بسم الله الرحمن الرحيم",
    id: "Dengan nama Allah Yang Maha Pengasih, Maha Penyayang.",
    en: "In the Name of Allah—the Most Compassionate, Most Merciful.",
  },
  {
    s: 2,
    a: 255,
    ar: "الله لا اله الا هو الحي القيوم",
    id: "Allah, tidak ada tuhan selain Dia, Yang Hidup kekal lagi terus menerus mengurus makhluk-Nya.",
    en: "Allah! There is no god worthy of worship except Him, the Ever-Living, All-Sustaining.",
  },
  {
    s: 18,
    a: 10,
    ar: "اذ اوى الفتيه الى الكهف",
    id: "Ketika para pemuda itu berlindung ke dalam gua (Al-Kahf).",
    en: "When the youths sought refuge in the Cave.",
  },
];

describe("filterSearchIndex", () => {
  it("returns nothing for queries shorter than two characters", () => {
    expect(filterSearchIndex(entries, "a")).toEqual([]);
    expect(filterSearchIndex(entries, " ")).toEqual([]);
  });

  it("matches Arabic queries against the normalized Arabic field", () => {
    // Query with full diacritics must match the stripped index entry.
    const results = filterSearchIndex(entries, "الْكَهْفِ");
    expect(results).toHaveLength(1);
    expect(results[0].field).toBe("ar");
    expect(results[0].entry.s).toBe(18);
  });

  it("matches Latin queries against Indonesian first, then English", () => {
    const results = filterSearchIndex(entries, "Allah");
    expect(results.length).toBeGreaterThanOrEqual(2);
    expect(results.every((r) => r.field === "id")).toBe(true);
  });

  it("falls back to the English field when only English matches", () => {
    const results = filterSearchIndex(entries, "Cave");
    expect(results).toHaveLength(1);
    expect(results[0].field).toBe("en");
    expect(results[0].entry.s).toBe(18);
  });

  it("is case-insensitive for Latin queries", () => {
    expect(filterSearchIndex(entries, "ever-living")).toHaveLength(1);
  });

  it("respects the limit", () => {
    expect(filterSearchIndex(entries, "Allah", 1)).toHaveLength(1);
  });
});

describe("makeSnippet", () => {
  it("returns the whole text when it fits the radius", () => {
    expect(makeSnippet("short text", 0, 5, 60)).toBe("short text");
  });

  it("adds ellipses when the match sits deep inside a long text", () => {
    const text = `${"a".repeat(200)}match${"b".repeat(200)}`;
    const snippet = makeSnippet(text, 200, 5, 20);
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
    expect(snippet).toContain("match");
  });

  it("omits the leading ellipsis at the start of the text", () => {
    const text = `match${"b".repeat(200)}`;
    const snippet = makeSnippet(text, 0, 5, 20);
    expect(snippet.startsWith("match")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
  });
});

describe("filterSearchIndex ranking", () => {
  const rankedEntries: SearchIndexEntry[] = [
    // First in file order, but the match is mid-word and deep in the text.
    { s: 1, a: 1, ar: "x", id: "pbahagia sekali merasakan nikmat yang panjang ini", en: "" },
    // Later in file order, boundary match right at the start.
    { s: 2, a: 2, ar: "x", id: "bahagia itu sederhana", en: "" },
    // Boundary match, but later offset than the previous entry.
    { s: 3, a: 3, ar: "x", id: "hidup yang bahagia selalu", en: "" },
  ];

  it("word-boundary hits outrank mid-word hits regardless of file order", () => {
    const results = filterSearchIndex(rankedEntries, "bahagia");
    expect(results.map((r) => r.entry.s)).toEqual([2, 3, 1]);
  });

  it("applies the limit after ranking, so the best hits win the slots", () => {
    const results = filterSearchIndex(rankedEntries, "bahagia", 2);
    expect(results.map((r) => r.entry.s)).toEqual([2, 3]);
  });
});

describe("matchSurahs", () => {
  const names = (query: string) =>
    matchSurahs(SURAH_INDEX, query).map((m) => `${m.meta.number}:${m.ayah ?? ""}`);

  it("resolves surah numbers and ayah references", () => {
    expect(names("18")).toEqual(["18:"]);
    expect(names("2:255")).toEqual(["2:255"]);
    expect(names("2 255")).toEqual(["2:255"]);
  });

  it("rejects references that do not exist", () => {
    for (const query of ["0", "115", "1:8", "2:0"]) expect(names(query)).toEqual([]);
  });

  it("matches common Indonesian spellings", () => {
    expect(names("Al-Baqarah")).toEqual(["2:"]);
    expect(names("al fatihah")).toEqual(["1:"]);
    expect(names("yasin")).toContain("36:");
    expect(names("kahf")).toEqual(["18:"]);
  });

  it("does not mistake content words for surah names", () => {
    expect(names("Allah")).toEqual([]);
    expect(names("الله")).toEqual([]);
  });

  it("jumps to an ayah of a named surah", () => {
    for (const query of [
      "Al-Baqarah 282",
      "al baqara:282",
      "surah al-baqarah ayat 282",
      "QS 2:282",
      "2.282",
      "البقرة ٢٨٢",
      "٢:٢٨٢",
    ]) {
      expect(names(query)[0], query).toBe("2:282");
    }
    expect(names("yasin 1")).toEqual(["36:1"]);
    expect(names("36:1")).toEqual(["36:1"]);
  });

  it("finds surahs by Arabic name and by Indonesian or English meaning", () => {
    expect(names("الْكَهْفِ")).toEqual(["18:"]);
    expect(names("سورة يس")).toEqual(["36:"]);
    expect(names("sapi betina")).toEqual(["2:"]);
    expect(names("lebah")).toEqual(["16:"]);
    expect(names("the cave")).toEqual(["18:"]);
    expect(names("cave")).toEqual(["18:"]);
  });

  it("puts an exact name before longer ones", () => {
    expect(names("nas")[0]).toBe("114:");
    expect(names("an-nasr")[0]).toBe("110:");
  });

  it("finds every surah by its own names", () => {
    for (const surah of SURAH_INDEX) {
      const [latin] = SURAH_NAMES_ID[surah.number - 1];
      for (const name of [surah.englishName, latin, surah.name]) {
        expect(names(name), name).toContain(`${surah.number}:`);
      }
    }
  });
});

describe("findOutOfRangeSurah", () => {
  it("names the surah only when the ayah does not exist", () => {
    expect(findOutOfRangeSurah(SURAH_INDEX, "2:287")?.number).toBe(2);
    expect(findOutOfRangeSurah(SURAH_INDEX, "yasin 99")?.number).toBe(36);
    expect(findOutOfRangeSurah(SURAH_INDEX, "2:286")).toBeNull();
    expect(findOutOfRangeSurah(SURAH_INDEX, "sabar")).toBeNull();
  });
});

describe("matchJuz", () => {
  it("lists the typed juz first and rejects others", () => {
    expect(matchJuz("juz 30")).toEqual([30]);
    expect(matchJuz("Juz 3")).toEqual([3, 30]);
    expect(matchJuz("juz")).toHaveLength(30);
    for (const query of ["juz 0", "juz 31", "30", "juzur"]) expect(matchJuz(query)).toEqual([]);
  });
});
