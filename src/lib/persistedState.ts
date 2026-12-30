import { TRANSLATION_SOURCES } from "../data/translation-sources";
import { ayahNumberOrNull, isKhatams } from "./khatam";
import { isKhatamPlan } from "./khatamPlanner";
import { normalizeTags, readNote } from "./notes";
import { SHOLAT_METHODS } from "./sholatMethods";

type Dict = Record<string, unknown>;

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const AYAH_KEY = /^\d{1,3}:\d{1,3}$/;

function isDict(value: unknown): value is Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIntBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isNumberBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && value >= min && value <= max;
}

function isTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value === "") return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function isTranslation(language: "id" | "en") {
  return (value: unknown) =>
    value === null ||
    TRANSLATION_SOURCES.some((s) => s.language === language && s.identifier === value);
}

const isIdTranslation = isTranslation("id");
const isEnTranslation = isTranslation("en");

const isBoolean = (value: unknown) => typeof value === "boolean";

const VALIDATORS: Record<string, (value: unknown) => boolean> = {
  theme: (v) => v === "dark" || v === "light",
  readingMode: (v) => v === "pager" || v === "mushaf",
  idTranslation: isIdTranslation,
  enTranslation: isEnTranslation,
  hiddenTranslations: (v) =>
    v === null ||
    (isDict(v) &&
      isIdTranslation(v.id) &&
      isEnTranslation(v.en) &&
      (v.id !== null || v.en !== null)),
  lastViewed: (v) =>
    v === null ||
    (isDict(v) &&
      isIntBetween(v.surahNumber, 1, 114) &&
      isIntBetween(v.ayahNumber, 1, 286) &&
      typeof v.timestamp === "number"),
  khatams: isKhatams,
  khatamPlan: (v) => v === null || isKhatamPlan(v),
  khatamAutoAdvance: isBoolean,
  alKahfDismissedDay: (v) => v === null || (typeof v === "string" && DAY_KEY.test(v)),
  location: (v) =>
    v === null ||
    (isDict(v) &&
      typeof v.label === "string" &&
      isNumberBetween(v.latitude, -90, 90) &&
      isNumberBetween(v.longitude, -180, 180) &&
      isTimeZone(v.timezone)),
  sholatMethod: (v) => SHOLAT_METHODS.some((method) => method.id === v),
  audioAutoAdvance: isBoolean,
  keyboardShortcuts: isBoolean,
};

function isBookmark(value: unknown): boolean {
  return (
    isDict(value) &&
    isIntBetween(value.surah, 1, 114) &&
    isIntBetween(value.ayah, 1, 286) &&
    typeof value.createdAt === "number"
  );
}

/** A "surah:ayah" key that names a real ayah. */
export function isAyahKey(value: unknown): value is string {
  const [, surah, ayah] = /^([1-9]\d{0,2}):([1-9]\d{0,2})$/.exec(String(value)) ?? [];
  return ayahNumberOrNull({ surah: Number(surah), ayah: Number(ayah) }) !== null;
}

/** Entries under a real ayah whose value `read` accepts. */
function byAyah<T>(value: Dict, read: (item: unknown) => T | null): Record<string, T> {
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) => {
      const clean = isAyahKey(key) ? read(item) : null;
      return clean === null ? [] : [[key, clean] as const];
    }),
  );
}

/** No count limit: two devices' tags may merge past it, and dropping would delete them. */
function readTags(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const tags = normalizeTags(value.filter((tag) => typeof tag === "string"));
  return tags.length > 0 ? tags : null;
}

/**
 * Keep only the persisted fields that validate; anything malformed falls back
 * to its default. Collections are filtered per item, so one bad bookmark
 * never costs the reader the rest of them.
 */
export function sanitizePersistedState(persisted: unknown): Dict {
  if (!isDict(persisted)) return {};
  const clean: Dict = {};
  for (const [key, isValid] of Object.entries(VALIDATORS)) {
    if (key in persisted && isValid(persisted[key])) clean[key] = persisted[key];
  }
  if (Array.isArray(persisted.bookmarks)) {
    clean.bookmarks = persisted.bookmarks.filter(isBookmark);
  }
  if (isDict(persisted.notes)) clean.notes = byAyah(persisted.notes, readNote);
  if (isDict(persisted.tags)) clean.tags = byAyah(persisted.tags, readTags);
  if (isDict(persisted.readingLog)) {
    clean.readingLog = Object.fromEntries(
      Object.entries(persisted.readingLog)
        .filter((entry): entry is [string, unknown[]] => {
          return DAY_KEY.test(entry[0]) && Array.isArray(entry[1]);
        })
        .map(([day, ayahs]) => [
          day,
          ayahs.filter((ayah) => typeof ayah === "string" && AYAH_KEY.test(ayah)),
        ]),
    );
  }
  return clean;
}

/** localStorage that never throws: blocked or full storage must not stop reading. */
export const safeLocalStorage = {
  getItem(name: string): string | null {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem(name: string, value: string): void {
    try {
      localStorage.setItem(name, value);
    } catch {
      // Quota exceeded or storage disabled: state stays in memory only.
    }
  },
  removeItem(name: string): void {
    try {
      localStorage.removeItem(name);
    } catch {
      // Same as setItem.
    }
  },
};
