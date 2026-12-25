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

/** Fold transliteration variants: "Yaseen"/"Yasin", "Faatiha"/"Fatihah". Double l stays: "Allah". */
function foldName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/([^l])\1+/g, "$1");
}

/** Direct jumps: "18", "2:255", "2 255" or a surah name. */
export function matchSurahs(surahs: SurahMeta[], query: string, limit = 4): SurahMatch[] {
  const reference = /^(\d{1,3})(?:\s*[:\s]\s*(\d{1,3}))?$/.exec(query.trim());
  if (reference) {
    const meta = surahs[Number(reference[1]) - 1];
    if (!meta) return [];
    const ayah = reference[2] ? Number(reference[2]) : null;
    if (ayah !== null && (ayah < 1 || ayah > meta.numberOfAyahs)) return [];
    return [{ meta, ayah }];
  }

  const needle = foldName(query);
  if (needle.length < 3) return [];
  // Indonesian spelling adds a final h: "Al-Baqarah" for "Al-Baqara".
  const withoutH = needle.length >= 5 && needle.endsWith("ah") ? needle.slice(0, -1) : null;
  return surahs
    .filter((surah) => {
      const name = foldName(surah.englishName);
      return name.includes(needle) || (withoutH !== null && name.endsWith(withoutH));
    })
    .slice(0, limit)
    .map((meta) => ({ meta, ayah: null }));
}
