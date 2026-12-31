/*
 * Personal notes and tags per ayah ("surah:ayah"). Plain data and text only:
 * the store, the persisted-state validator, sync and /bookmarks share these rules.
 */

export interface AyahNote {
  text: string;
  updatedAt: number;
}

export type Notes = Record<string, AyahNote>;
/** Sorted and unique per ayah, so every device holds the same value. */
export type AyahTags = Record<string, string[]>;

export const NOTE_MAX_LENGTH = 2000;
export const TAG_MAX_LENGTH = 30;
/** Limits what can be added here; a merge of two devices may briefly hold more. */
export const MAX_TAGS_PER_AYAH = 8;
export const SUGGESTED_TAGS = ["doa", "hafalan", "tadabbur"];

/** `slice` that never leaves half of a surrogate pair behind. */
const truncate = (text: string, length: number): string =>
  text.length <= length ? text : text.slice(0, length).replace(/[\uD800-\uDBFF]$/, "");

export const cleanNote = (text: string): string => truncate(text.trim(), NOTE_MAX_LENGTH).trimEnd();

export const normalizeTag = (tag: string): string =>
  truncate(
    tag.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim(),
    TAG_MAX_LENGTH,
  ).trimEnd();

export const normalizeTags = (tags: readonly string[]): string[] =>
  [...new Set(tags.map(normalizeTag))].filter((tag) => tag !== "").sort();

/** A note from storage or another device; null when it is not one. */
export function readNote(value: unknown): AyahNote | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("text" in value) ||
    !("updatedAt" in value)
  ) {
    return null;
  }
  const { text, updatedAt } = value;
  if (typeof text !== "string" || typeof updatedAt !== "number") return null;
  if (!Number.isFinite(updatedAt) || updatedAt < 0) return null;
  const clean = cleanNote(text);
  return clean === "" ? null : { text: clean, updatedAt: Math.floor(updatedAt) };
}

/** Combine notes by ayah. The second map wins when timestamps are equal. */
export function mergeNotes(first: Notes, second: Notes): Notes {
  const notes = { ...first };
  for (const [key, note] of Object.entries(second)) {
    const previous = notes[key];
    if (previous === undefined || note.updatedAt >= previous.updatedAt) notes[key] = note;
  }
  return notes;
}

export interface SearchableAyah {
  surah: number;
  ayah: number;
  /** Every name the surah is known by. */
  names: readonly string[];
  note: string;
  tags: readonly string[];
}

/** Lower case without diacritics, hyphens or apostrophes: "Al-Baqarah" ≈ "albaqarah". */
const fold = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’`-]/g, "")
    .toLowerCase();

/** Every typed word must be found; "2:255" and bare numbers name a place exactly. */
export function matchesAyah(query: string, { surah, ayah, names, note, tags }: SearchableAyah) {
  const text = fold([...names, note, ...tags].join("\n"));
  return fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => {
      if (/^\d+:\d*$/.test(word)) {
        const [s, a] = word.split(":");
        if (Number(s) === surah && (a === "" || Number(a) === ayah)) return true;
      } else if (/^\d+$/.test(word)) {
        if (Number(word) === surah || Number(word) === ayah) return true;
      }
      return text.includes(word);
    });
}
