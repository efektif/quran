import juzMap from "../../public/data/juz-map.json";
import { SURAH_INDEX } from "../data/surah-index";
import { SURAH_NAMES_ID } from "../data/surah-names-id";
import {
  filterSearchIndex,
  makeSnippet,
  matchJuz,
  matchSurahs,
  type SearchResult,
  type SurahMatch,
} from "./search";
import type { Bookmark, LastViewed, ReadingMode, Theme } from "./store";
import type { SearchIndexEntry, SurahMeta } from "./types";

export type SpotlightAction =
  | "toggle-mode"
  | "toggle-translation"
  | "toggle-theme"
  | "random-ayah"
  | "random-surah"
  | "support";

export interface SpotlightItem {
  /** Unique within the whole list. */
  id: string;
  title: string;
  detail?: string;
  /** Arabic surah name, shown at the end of the row. */
  arabic?: string;
  /** Matching verse text, shown instead of `detail`. */
  snippet?: { text: string; rtl: boolean };
  target: { href: string } | { action: SpotlightAction };
}

export interface SpotlightGroup {
  id: string;
  label: string;
  items: SpotlightItem[];
}

export interface SpotlightContext {
  /** Null until the verse index has loaded. */
  index: SearchIndexEntry[] | null;
  theme: Theme;
  readingMode: ReadingMode;
  translationsVisible: boolean;
  supportAvailable: boolean;
  lastViewed: LastViewed | null;
  readingLog: Record<string, string[]>;
  bookmarks: Bookmark[];
}

const SURAH_LIMIT = 6;
const BOOKMARK_LIMIT = 5;
const RECENT_LIMIT = 2;

export function surahHref(surah: number, ayah: number | null): string {
  return ayah === null ? `/surah/${surah}/` : `/surah/${surah}/?ayat=${ayah}`;
}

/** Everything Spotlight lists for a query. Verse text comes last: it is the longest group. */
export function buildSpotlight(query: string, context: SpotlightContext): SpotlightGroup[] {
  const trimmed = query.trim();
  const groups = trimmed === "" ? startGroups(context) : resultGroups(trimmed, context);
  return groups.filter((group) => group.items.length > 0);
}

function startGroups(context: SpotlightContext): SpotlightGroup[] {
  return [
    // Already offers the last read ayah, so the actions below leave it out.
    { id: "jump", label: "Lompat Cepat", items: recentItems(context) },
    {
      id: "bookmarks",
      label: "Penanda",
      items: newestFirst(context.bookmarks).slice(0, BOOKMARK_LIMIT).map(bookmarkItem),
    },
    {
      id: "actions",
      label: "Aksi Cepat",
      items: actionEntries({ ...context, lastViewed: null }).map(({ item }) => item),
    },
  ];
}

function resultGroups(query: string, context: SpotlightContext): SpotlightGroup[] {
  const matches = matchSurahs(SURAH_INDEX, query, SURAH_LIMIT);
  const isNumber = /^[\d٠-٩]+$/.test(query);
  // "2:255", "yasin 1" and "18" name one place; a surah name is a search result.
  const direct = isNumber || matches.some(({ ayah }) => ayah !== null);
  const juz = matchJuz(isNumber ? `juz ${query}` : query);
  const exactJuz = isNumber ? juz.slice(0, 1) : juz;
  const jumps = [...(direct ? matches.map(surahItem) : []), ...exactJuz.map(juzItem)];

  const bookmarks = matchesKeywords(query, ["penanda", "bookmark", "tersimpan"])
    ? context.bookmarks
    : context.bookmarks.filter(
        (bookmark) => !direct && matches.some(({ meta }) => meta.number === bookmark.surah),
      );
  const verses = context.index && jumps.length === 0 ? filterSearchIndex(context.index, query) : [];

  return [
    { id: "jump", label: "Lompat Cepat", items: jumps },
    { id: "surahs", label: "Surah", items: direct ? [] : matches.map(surahItem) },
    {
      id: "actions",
      label: "Aksi Cepat",
      items: actionEntries(context)
        .filter(({ item, keywords }) =>
          matchesKeywords(query, [...item.title.toLowerCase().split(" "), ...keywords]),
        )
        .map(({ item }) => item),
    },
    {
      id: "bookmarks",
      label: "Penanda",
      items: newestFirst(bookmarks).slice(0, BOOKMARK_LIMIT).map(bookmarkItem),
    },
    {
      id: "verses",
      label: "Ayat",
      items: verses.map((result) => verseItem(result, query.length)),
    },
  ];
}

/** Every typed word must start one of the keywords. */
function matchesKeywords(query: string, keywords: string[]): boolean {
  if (query.length < 3) return false;
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => keywords.some((keyword) => keyword.startsWith(word)));
}

function newestFirst(bookmarks: Bookmark[]): Bookmark[] {
  return [...bookmarks].sort((a, b) => b.createdAt - a.createdAt);
}

function surahItem({ meta, ayah }: SurahMatch): SpotlightItem {
  const [latin, meaning] = SURAH_NAMES_ID[meta.number - 1];
  return {
    id: `surah-${meta.number}`,
    title:
      ayah === null
        ? `${meta.number}. ${meta.englishName}`
        : `${meta.englishName} ${meta.number}:${ayah}`,
    detail:
      ayah === null
        ? [...new Set([latin, meaning]), `${meta.numberOfAyahs} ayat`].join(" · ")
        : `Buka ayat ${ayah}`,
    arabic: meta.name,
    target: { href: surahHref(meta.number, ayah) },
  };
}

function juzItem(juz: number): SpotlightItem {
  const start = juzMap[juz - 1];
  return {
    id: `juz-${juz}`,
    title: `Juz ${juz}`,
    detail: `Mulai dari ${start.surahEnglishName} ayat ${start.ayahNumber}`,
    target: { href: `/juz/${juz}/` },
  };
}

function bookmarkItem({ surah, ayah }: Bookmark): SpotlightItem {
  const meta = SURAH_INDEX[surah - 1];
  return {
    id: `bookmark-${surah}-${ayah}`,
    title: `${meta.englishName} ${surah}:${ayah}`,
    arabic: meta.name,
    target: { href: surahHref(surah, ayah) },
  };
}

function verseItem({ entry, field, offset }: SearchResult, queryLength: number): SpotlightItem {
  return {
    id: `verse-${entry.s}-${entry.a}`,
    title: `${SURAH_INDEX[entry.s - 1].englishName} ${entry.s}:${entry.a}`,
    snippet: { text: makeSnippet(entry[field], offset, queryLength), rtl: field === "ar" },
    target: { href: surahHref(entry.s, entry.a) },
  };
}

function continueItem({ surahNumber, ayahNumber }: LastViewed): SpotlightItem {
  const meta = SURAH_INDEX[surahNumber - 1];
  return {
    id: "continue",
    title: "Lanjutkan membaca",
    detail: `${meta.englishName}, ayat ${ayahNumber}`,
    arabic: meta.name,
    target: { href: surahHref(surahNumber, ayahNumber) },
  };
}

/** The last read ayah, then the latest ayah of the surahs read before it. */
function recentItems({ lastViewed, readingLog }: SpotlightContext): SpotlightItem[] {
  if (!lastViewed) return [];
  const latest = new Map<number, number>();
  const days = Object.keys(readingLog).sort((a, b) => b.localeCompare(a));
  for (const day of days) {
    for (const key of [...readingLog[day]].reverse()) {
      const [surah, ayah] = key.split(":").map(Number);
      const known = SURAH_INDEX[surah - 1] !== undefined && surah !== lastViewed.surahNumber;
      if (known && !latest.has(surah)) latest.set(surah, ayah);
    }
  }
  const earlier = [...latest].slice(0, RECENT_LIMIT).map(([surah, ayah]): SpotlightItem => {
    const meta: SurahMeta = SURAH_INDEX[surah - 1];
    return {
      id: `recent-${surah}`,
      title: `${meta.englishName} ${surah}:${ayah}`,
      detail: "Baru dibaca",
      arabic: meta.name,
      target: { href: surahHref(surah, ayah) },
    };
  });
  return [continueItem(lastViewed), ...earlier];
}

interface ActionEntry {
  item: SpotlightItem;
  /** Lowercase words that find the action besides its title. */
  keywords: string[];
}

function actionEntries(context: SpotlightContext): ActionEntry[] {
  const mushaf = context.readingMode === "mushaf";
  const dark = context.theme === "dark";
  const entries: ActionEntry[] = [
    {
      item: {
        id: "toggle-mode",
        title: mushaf ? "Ganti ke mode Scroll" : "Ganti ke mode Mushaf",
        detail: mushaf ? "Satu ayat per layar" : "Semua ayat dalam satu halaman",
        target: { action: "toggle-mode" },
      },
      keywords: ["mushaf", "scroll", "bacaan", "tampilan"],
    },
    {
      item: {
        id: "toggle-translation",
        title: context.translationsVisible ? "Sembunyikan terjemahan" : "Tampilkan terjemahan",
        target: { action: "toggle-translation" },
      },
      keywords: ["terjemah", "arti", "translation"],
    },
    {
      item: {
        id: "toggle-theme",
        title: dark ? "Aktifkan mode terang" : "Aktifkan mode gelap",
        target: { action: "toggle-theme" },
      },
      keywords: ["tema", "gelap", "terang", "dark", "light", "theme"],
    },
    {
      item: { id: "random-ayah", title: "Buka ayat acak", target: { action: "random-ayah" } },
      keywords: ["random"],
    },
    {
      item: { id: "random-surah", title: "Buka surah acak", target: { action: "random-surah" } },
      keywords: ["random"],
    },
    {
      item: { id: "open-bookmarks", title: "Buka Bookmark", target: { href: "/bookmarks/" } },
      keywords: ["penanda", "tersimpan"],
    },
    {
      item: { id: "open-sholat", title: "Buka jadwal sholat", target: { href: "/sholat/" } },
      keywords: ["salat", "shalat", "waktu"],
    },
    {
      item: { id: "open-khatam", title: "Buka Khatam Planner", target: { href: "/khatam/" } },
      keywords: ["khatam", "target", "ramadan", "rencana", "harian"],
    },
    {
      item: { id: "open-sync", title: "Buka Sync & Perangkat", target: { href: "/sync/" } },
      keywords: ["sinkron", "sinkronisasi", "cadangan", "backup"],
    },
  ];
  if (context.lastViewed) {
    entries.unshift({
      item: { ...continueItem(context.lastViewed), id: "continue-action" },
      keywords: ["terakhir", "dibaca", "lanjut"],
    });
  }
  if (context.supportAvailable) {
    entries.push({
      item: {
        id: "support",
        title: "Sedekah infrastruktur",
        detail: "Bantu biaya operasional, sepenuhnya sukarela",
        target: { action: "support" },
      },
      keywords: ["dukung", "donasi", "infaq"],
    });
  }
  return entries;
}

const TOTAL_AYAHS = SURAH_INDEX.reduce((total, surah) => total + surah.numberOfAyahs, 0);

/** `random` is in [0, 1); every ayah of the Quran is equally likely. */
export function randomAyahHref(random: number): string {
  let position = Math.floor(random * TOTAL_AYAHS);
  for (const surah of SURAH_INDEX) {
    if (position < surah.numberOfAyahs) return surahHref(surah.number, position + 1);
    position -= surah.numberOfAyahs;
  }
  return surahHref(1, 1);
}

export function randomSurahHref(random: number): string {
  return surahHref(Math.floor(random * SURAH_INDEX.length) + 1, null);
}
