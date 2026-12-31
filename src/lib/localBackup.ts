import { isKhatams, mergeKhatams, type Khatams } from "./khatam";
import { mergeNotes, type Notes } from "./notes";
import { isAyahKey, sanitizePersistedState } from "./persistedState";
import {
  activeSchedule,
  isReviewTombstone,
  mergeReviewSchedules,
  parseReviewRecords,
  tombstonesOf,
  type ReviewRecords,
} from "./reviewSchedule";
import type { Bookmark } from "./store";

const FORMAT = "efektif.quran-backup/v1";
const VERSION = 1;
export const BACKUP_MAX_BYTES = 2 * 1024 * 1024;

const FIELDS = {
  backup: new Set(["format", "version", "bookmarks", "notes", "khatams", "review"]),
  bookmark: new Set(["surah", "ayah", "createdAt"]),
  note: new Set(["text", "updatedAt"]),
  review: new Set(["version", "entries", "tombstones"]),
  reviewEntry: new Set(["step", "due", "reviewed", "updatedAt", "deleted"]),
};

export interface BackupData {
  bookmarks: Bookmark[];
  notes: Notes;
  khatams: Khatams;
  review: ReviewRecords;
}

export type BackupParseResult =
  | { _tag: "Valid"; data: BackupData }
  | { _tag: "TooLarge" }
  | { _tag: "UnsupportedVersion" }
  | { _tag: "Invalid" };

export interface BackupCounts {
  added: number;
  updated: number;
  unchanged: number;
}

export type BackupPreview = Record<keyof BackupData, BackupCounts> & { unscheduled: number };

const bookmarkKey = ({ surah, ayah }: Bookmark) => `${surah}:${ayah}`;

export function serializeLocalBackup({ bookmarks, notes, khatams, review }: BackupData): string {
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    bookmarks: bookmarks.map(({ surah, ayah, createdAt }) => ({ surah, ayah, createdAt })),
    notes: Object.fromEntries(
      Object.entries(notes).map(([key, { text, updatedAt }]) => [key, { text, updatedAt }]),
    ),
    khatams,
    review: {
      version: VERSION,
      entries: Object.fromEntries(
        Object.entries(activeSchedule(review)).map(([key, { step, due, reviewed, updatedAt }]) => [
          key,
          { step, due, reviewed, updatedAt },
        ]),
      ),
      tombstones: tombstonesOf(review),
    },
  });
}

export function isOversizedBackup(raw: string): boolean {
  return (
    raw.length > BACKUP_MAX_BYTES || new TextEncoder().encode(raw).byteLength > BACKUP_MAX_BYTES
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyFields(value: Record<string, unknown>, fields: ReadonlySet<string>): boolean {
  return Object.keys(value).every((key) => fields.has(key));
}

// Leave room for incrementing a previous timestamp even on devices with skewed clocks.
const isTimestamp = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value < Number.MAX_SAFE_INTEGER;

function isBookmark(value: unknown): value is Bookmark {
  return (
    isRecord(value) &&
    hasOnlyFields(value, FIELDS.bookmark) &&
    typeof value.surah === "number" &&
    typeof value.ayah === "number" &&
    isAyahKey(`${value.surah}:${value.ayah}`) &&
    isTimestamp(value.createdAt)
  );
}

function isUnchangedNotes(raw: unknown, clean: unknown): clean is Notes {
  if (!isRecord(raw) || !isRecord(clean)) return false;
  if (Object.keys(raw).length !== Object.keys(clean).length) return false;
  return Object.entries(raw).every(([key, value]) => {
    const note = clean[key];
    return (
      isRecord(value) &&
      hasOnlyFields(value, FIELDS.note) &&
      isRecord(note) &&
      note.text === value.text &&
      note.updatedAt === value.updatedAt &&
      isTimestamp(value.updatedAt)
    );
  });
}

function readBackupReview(value: unknown): ReviewRecords | null {
  if (!isRecord(value) || !hasOnlyFields(value, FIELDS.review)) return null;
  const { version, entries, tombstones } = value;
  if (version !== VERSION || !isRecord(entries) || !isRecord(tombstones)) return null;
  for (const [key, entry] of Object.entries(entries)) {
    if (
      Object.hasOwn(tombstones, key) ||
      !isRecord(entry) ||
      !hasOnlyFields(entry, FIELDS.reviewEntry) ||
      typeof entry.step !== "number" ||
      typeof entry.due !== "string" ||
      !(entry.reviewed === null || typeof entry.reviewed === "string") ||
      (entry.updatedAt !== undefined && !isTimestamp(entry.updatedAt)) ||
      (entry.deleted !== undefined && entry.deleted !== false)
    )
      return null;
  }
  if (!Object.values(tombstones).every(isTimestamp)) return null;

  const parsed = parseReviewRecords(JSON.stringify(value));
  return parsed.issue === null ? parsed.records : null;
}

/** The storage codecs can salvage partial data. A backup must pass as a whole. */
export function parseLocalBackup(raw: string): BackupParseResult {
  if (isOversizedBackup(raw)) return { _tag: "TooLarge" };
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return { _tag: "Invalid" };
  }
  if (!isRecord(input)) return { _tag: "Invalid" };
  if (input.format !== FORMAT || input.version !== VERSION) {
    return { _tag: "UnsupportedVersion" };
  }
  if (!hasOnlyFields(input, FIELDS.backup)) {
    return { _tag: "Invalid" };
  }

  const { bookmarks, notes, khatams } = sanitizePersistedState(input);
  if (
    !Array.isArray(input.bookmarks) ||
    !Array.isArray(bookmarks) ||
    input.bookmarks.length !== bookmarks.length ||
    !bookmarks.every(isBookmark) ||
    new Set(bookmarks.map(bookmarkKey)).size !== bookmarks.length ||
    !isUnchangedNotes(input.notes, notes) ||
    !isKhatams(khatams)
  )
    return { _tag: "Invalid" };

  const review = readBackupReview(input.review);
  if (review === null) return { _tag: "Invalid" };
  return { _tag: "Valid", data: { bookmarks, notes, khatams, review } };
}

function mergeBookmarks(local: Bookmark[], incoming: Bookmark[]) {
  const known = new Set(local.map(bookmarkKey));
  const added = incoming.filter((bookmark) => !known.has(bookmarkKey(bookmark)));
  return {
    data: added.length === 0 ? local : [...local, ...added],
    counts: { added: added.length, updated: 0, unchanged: incoming.length - added.length },
  };
}

/** Count only items present in the backup. Keep original references for no-op writes. */
function mergeCollection<T>(
  local: Readonly<Record<string, T>>,
  incoming: Readonly<Record<string, T>>,
  merged: Readonly<Record<string, T>>,
  equal: (a: T, b: T) => boolean = Object.is,
) {
  const counts: BackupCounts = { added: 0, updated: 0, unchanged: 0 };
  const data: Record<string, T> = { ...local };
  for (const key of Object.keys(incoming)) {
    const previous = local[key];
    const next = merged[key];
    if (!Object.hasOwn(local, key)) {
      counts.added += 1;
      data[key] = next;
    } else if (equal(previous, next)) {
      counts.unchanged += 1;
    } else {
      counts.updated += 1;
      data[key] = next;
    }
  }
  return { counts, data: counts.added + counts.updated === 0 ? local : data };
}

export function mergeLocalBackup(local: BackupData, incoming: BackupData) {
  const bookmarks = mergeBookmarks(local.bookmarks, incoming.bookmarks);
  // Preserve the local note when both copies have the same edit time.
  const notes = mergeCollection(
    local.notes,
    incoming.notes,
    mergeNotes(incoming.notes, local.notes),
  );
  const khatams = mergeCollection(
    local.khatams,
    incoming.khatams,
    mergeKhatams(local.khatams, incoming.khatams),
    (before, after) => JSON.stringify(before) === JSON.stringify(after),
  );
  const review = mergeCollection(
    local.review,
    incoming.review,
    mergeReviewSchedules(local.review, incoming.review),
  );
  const unscheduled = Object.entries(local.review).filter(
    ([key, record]) => !isReviewTombstone(record) && isReviewTombstone(review.data[key]),
  ).length;
  const preview: BackupPreview = {
    bookmarks: bookmarks.counts,
    notes: notes.counts,
    khatams: khatams.counts,
    review: review.counts,
    unscheduled,
  };
  const data: BackupData = {
    bookmarks: bookmarks.data,
    notes: notes.data,
    khatams: khatams.data,
    review: review.data,
  };
  return { data, preview };
}
