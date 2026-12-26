import { SURAH_NAMES_ID } from "../data/surah-names-id";
import { normalizeArabic } from "./arabic";
import type { SearchIndexEntry, SurahMeta } from "./types";

export interface SearchResult {
  entry: SearchIndexEntry;
  /** Which field matched, drives snippet rendering. */
  field: "ar" | "id" | "en";
  /** Character offset of the match inside the field's text. */
  offset: number;
}

const ARABIC_PATTERN = /[؀-ۿ]/;

/** A match at text start or right after whitespace outranks a mid-word hit. */
function boundaryTier(text: string, offset: number): number {
  if (offset === 0) return 0;
  const prev = text[offset - 1];
  return prev === " " || prev === "\t" || prev === "\n" ? 0 : 1;
}

/**
 * Substring search over the prebuilt index. Arabic queries match the
 * normalized Arabic text; Latin queries match both translations.
 * Results rank by: word-boundary matches first, then earlier match offset,
 * then index order — so the best hits win the limited slots (the full index
 * is scanned, not just the first matches in file order).
 */
export function filterSearchIndex(
  entries: SearchIndexEntry[],
  query: string,
  limit = 30,
): SearchResult[] {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const ranked: Array<{ result: SearchResult; tier: number; order: number }> = [];
  const consider = (
    entry: SearchIndexEntry,
    field: SearchResult["field"],
    text: string,
    offset: number,
    order: number,
  ) => {
    if (offset < 0) return;
    ranked.push({ result: { entry, field, offset }, tier: boundaryTier(text, offset), order });
  };

  if (ARABIC_PATTERN.test(trimmed)) {
    const normalizedQuery = normalizeArabic(trimmed);
    entries.forEach((entry, order) => {
      consider(entry, "ar", entry.ar, entry.ar.indexOf(normalizedQuery), order);
    });
  } else {
    const lowerQuery = trimmed.toLowerCase();
    entries.forEach((entry, order) => {
      const idOffset = entry.id.toLowerCase().indexOf(lowerQuery);
      const enOffset = entry.en.toLowerCase().indexOf(lowerQuery);
      if (idOffset >= 0 && (enOffset < 0 || idOffset <= enOffset)) {
        consider(entry, "id", entry.id, idOffset, order);
      } else if (enOffset >= 0) {
        consider(entry, "en", entry.en, enOffset, order);
      }
    });
  }

  return ranked
    .sort((a, b) => a.tier - b.tier || a.result.offset - b.result.offset || a.order - b.order)
    .slice(0, limit)
    .map((r) => r.result);
}

/** Short excerpt around a match for result lists. */
export function makeSnippet(
  text: string,
  offset: number,
  queryLength: number,
  radius = 60,
): string {
  const start = Math.max(0, offset - radius);
  const end = Math.min(text.length, offset + queryLength + radius);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  return `${prefix}${text.slice(start, end)}${suffix}`;
}

export interface SurahMatch {
  meta: SurahMeta;
  /** Set when the query names an ayah, e.g. "2:255". */
  ayah: number | null;
}

const ARTICLE = /^(?:aal-i|a[dnrstz]h?|asy|al)[-\s]+/;

/** Fold transliteration variants: "Yaseen"/"Yasin", "Faatiha"/"Fatihah". Double l stays: "Allah". */
function foldName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/([^l])\1+/g, "$1");
}

/** Lowercase, Western digits, single spaces; "qs"/"surah" prefixes and "ayat" dropped. */
function normalizeReference(query: string): string {
  return query
    .toLowerCase()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/\b(?:ayat|ayah)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:q\.?s\.?|surah?|surat|سوره|سورة)\s+/, "");
}

/** Lower is better; null when the surah does not match. */
function surahRank(surah: SurahMeta, needle: string): number | null {
  if (ARABIC_PATTERN.test(needle)) {
    const arabic = normalizeArabic(needle).replace(/^سوره /, "");
    const name = normalizeArabic(surah.name).replace(/^سوره /, "");
    if (!arabic) return null;
    if (name === arabic || name === `ال${arabic}`) return 0;
    if (arabic.length < 2 || !name.includes(arabic)) return null;
    return 1;
  }

  const folded = foldName(needle);
  // "Allah" is a content word, though it also sits inside "Al-Lahab".
  if (folded.length < 3 || folded === "allah") return null;
  const [latin, meaning] = SURAH_NAMES_ID[surah.number - 1];
  const spellings = [surah.englishName, latin].flatMap((name) => [
    foldName(name),
    foldName(name.toLowerCase().replace(ARTICLE, "")),
  ]);
  if (spellings.includes(folded)) return 0;
  if (spellings.some((name) => name.startsWith(folded))) return 1;
  if (spellings.some((name) => name.includes(folded))) return 2;
  const meanings = ` ${meaning} ${surah.englishNameTranslation.replace(/^The /, "")}`;
  return meanings.toLowerCase().includes(` ${needle.replace(/^the /, "")}`) ? 3 : null;
}

/** Surahs named by the query, best first, with the ayah as typed (it may not exist). */
function parseReference(surahs: SurahMeta[], query: string): SurahMatch[] {
  const text = normalizeReference(query);

  const numeric = /^(\d{1,3})(?:\s*[:.\s]\s*(\d{1,3}))?$/.exec(text);
  if (numeric) {
    const meta = surahs[Number(numeric[1]) - 1];
    return meta ? [{ meta, ayah: numeric[2] ? Number(numeric[2]) : null }] : [];
  }

  const named = /^(.*[^\d\s:.])\s*[:.\s]?\s*(\d{1,3})$/.exec(text);
  const needle = named ? named[1] : text;
  const ayah = named ? Number(named[2]) : null;
  return surahs
    .flatMap((meta) => {
      const rank = surahRank(meta, needle);
      return rank === null ? [] : [{ meta, rank }];
    })
    .sort((a, b) => a.rank - b.rank || a.meta.number - b.meta.number)
    .map(({ meta }) => ({ meta, ayah }));
}

function ayahExists({ meta, ayah }: SurahMatch): boolean {
  return ayah === null || (ayah >= 1 && ayah <= meta.numberOfAyahs);
}

/**
 * Direct jumps: "18", "2:255", "2 255", "Al-Baqarah 282", or a surah by its
 * Arabic, Latin, Indonesian or English name or meaning.
 */
export function matchSurahs(surahs: SurahMeta[], query: string, limit = 4): SurahMatch[] {
  return parseReference(surahs, query).filter(ayahExists).slice(0, limit);
}

/** The surah the reader meant when the ayah they typed does not exist in it. */
export function findOutOfRangeSurah(surahs: SurahMeta[], query: string): SurahMeta | null {
  const [best] = parseReference(surahs, query);
  return best && !ayahExists(best) ? best.meta : null;
}

/** "juz 3" matches 3 and then 30; "juz" alone matches all of them. */
export function matchJuz(query: string): number[] {
  const match = /^ju[zs]['’]?\s*(\d{0,2})$/.exec(normalizeReference(query));
  if (!match) return [];
  const typed = match[1].replace(/^0(?=\d)/, "");
  return Array.from({ length: 30 }, (_, index) => index + 1).filter((juz) =>
    String(juz).startsWith(typed),
  );
}
