import { describe, expect, test } from "vitest";

import {
  BACKUP_MAX_BYTES,
  mergeLocalBackup,
  parseLocalBackup,
  serializeLocalBackup,
  type BackupData,
} from "./localBackup";
import type { ReviewEntry } from "./reviewSchedule";

const bookmark = { surah: 1, ayah: 1, createdAt: 1 };
const note = { text: "Renungan pagi", updatedAt: 10 };
const review: ReviewEntry = { step: 0, due: "2026-12-31", reviewed: null };

function backup(data: Partial<BackupData> = {}): BackupData {
  return { bookmarks: [], notes: {}, khatams: {}, review: {}, ...data };
}

function file(fields: object) {
  return JSON.stringify({
    format: "efektif.quran-backup/v1",
    version: 1,
    bookmarks: [bookmark],
    notes: { "1:1": note },
    khatams: { "1": [[1, 7]] },
    review: { version: 1, entries: { "1:1": review }, tombstones: {} },
    ...fields,
  });
}

describe("local backup codec", () => {
  test("round-trips supported data and excludes both top-level and nested private fields", () => {
    const privateBookmark = { ...bookmark, location: "Private location" };
    const privateNote = { ...note, recoveryPhrase: "Secret phrase" };
    const privateReview = { ...review, relayUrl: "https://private-relay.example" };
    const state = {
      bookmarks: [privateBookmark],
      notes: { "1:1": privateNote },
      khatams: { "1": [[1, 7]], "2": [] },
      review: {
        "1:1": privateReview,
        "1:2": { deleted: true, updatedAt: 11 },
      },
      location: { latitude: -6, longitude: 107, timezone: "Asia/Jakarta" },
      sync: { recoveryPhrase: "Secret phrase", enabled: true, key: "Secret key" },
    } satisfies BackupData & { location: object; sync: object };
    const raw = serializeLocalBackup(state);
    expect(JSON.parse(raw)).toEqual({
      format: "efektif.quran-backup/v1",
      version: 1,
      bookmarks: [bookmark],
      notes: { "1:1": note },
      khatams: { "1": [[1, 7]], "2": [] },
      review: { version: 1, entries: { "1:1": review }, tombstones: { "1:2": 11 } },
    });
    expect(parseLocalBackup(raw)).toEqual({
      _tag: "Valid",
      data: backup({
        bookmarks: [bookmark],
        notes: { "1:1": note },
        khatams: { "1": [[1, 7]], "2": [] },
        review: { "1:1": review, "1:2": { deleted: true, updatedAt: 11 } },
      }),
    });
  });

  test("round-trips an empty backup", () => {
    expect(parseLocalBackup(serializeLocalBackup(backup()))).toEqual({
      _tag: "Valid",
      data: backup(),
    });
  });

  test("enforces the byte limit including multibyte text", () => {
    const raw = file({});
    expect(parseLocalBackup(raw.padEnd(BACKUP_MAX_BYTES, " "))._tag).toBe("Valid");
    expect(parseLocalBackup(raw.padEnd(BACKUP_MAX_BYTES + 1, " "))._tag).toBe("TooLarge");
    expect(parseLocalBackup("é".repeat(BACKUP_MAX_BYTES / 2 + 1))._tag).toBe("TooLarge");
  });

  test("distinguishes invalid JSON from an unsupported version", () => {
    expect(parseLocalBackup("{")._tag).toBe("Invalid");
    expect(parseLocalBackup(file({ format: "efektif.quran-backup/v2", version: 2 }))._tag).toBe(
      "UnsupportedVersion",
    );
    expect(parseLocalBackup(file({ version: "1" }))._tag).toBe("UnsupportedVersion");
  });

  test.each([
    ["malformed bookmark", { bookmarks: [bookmark, { ...bookmark, surah: "1" }] }],
    ["nonexistent ayah", { bookmarks: [bookmark, { ...bookmark, ayah: 8 }] }],
    ["duplicate bookmark", { bookmarks: [bookmark, bookmark] }],
    ["nonfinite timestamp", { bookmarks: [bookmark, { ...bookmark, createdAt: null }] }],
    ["missing notes", { notes: undefined }],
    ["noncanonical notes", { notes: { "1:1": note, "1:2": { ...note, text: " trim " } } }],
    [
      "invalid khatam range",
      {
        khatams: {
          "1": [
            [1, 7],
            [1, 6237],
          ],
        },
      },
    ],
    ["unknown private field", { location: { latitude: 1 } }],
    [
      "invalid review date",
      {
        review: {
          version: 1,
          entries: { "1:1": { ...review, due: "2026-02-30" } },
          tombstones: {},
        },
      },
    ],
    [
      "invalid review tombstone",
      {
        review: { version: 1, entries: { "1:1": review }, tombstones: { "1:2": -1 } },
      },
    ],
    [
      "conflicting review records in one file",
      {
        review: { version: 1, entries: { "1:1": review }, tombstones: { "1:1": 10 } },
      },
    ],
  ])("rejects the whole file for %s", (_label, fields) => {
    expect(parseLocalBackup(file(fields))).toEqual({ _tag: "Invalid" });
  });
});

describe("local backup merge", () => {
  test("previews per-category counts and preserves records from both copies", () => {
    const local = backup({
      bookmarks: [bookmark, { surah: 1, ayah: 2, createdAt: 2 }],
      notes: { "1:1": note, "1:2": note, "1:4": note },
      khatams: { "1": [[1, 4]], "2": [[1, 7]], "4": [] },
      review: {
        "1:1": review,
        "1:2": { deleted: true, updatedAt: 11 },
        "1:4": review,
      },
    });
    const before = serializeLocalBackup(local);
    const incoming = backup({
      bookmarks: [
        { ...bookmark, createdAt: 20 },
        { surah: 1, ayah: 3, createdAt: 20 },
      ],
      notes: {
        "1:1": { text: "Catatan baru", updatedAt: 20 },
        "1:2": { text: "Catatan dengan waktu sama", updatedAt: 10 },
        "1:3": note,
      },
      khatams: { "1": [[3, 6]], "2": [[3, 5]], "3": [] },
      review: {
        "1:1": { deleted: true, updatedAt: 20 },
        "1:2": { ...review, updatedAt: 10 },
        "1:3": { ...review, updatedAt: 20 },
      },
    });
    const result = mergeLocalBackup(local, incoming);
    expect(result.preview).toEqual({
      bookmarks: { added: 1, updated: 0, unchanged: 1 },
      notes: { added: 1, updated: 1, unchanged: 1 },
      khatams: { added: 1, updated: 1, unchanged: 1 },
      review: { added: 1, updated: 1, unchanged: 1 },
      unscheduled: 1,
    });
    expect(result.data).toEqual({
      bookmarks: [...local.bookmarks, incoming.bookmarks[1]],
      notes: { ...local.notes, "1:1": incoming.notes["1:1"], "1:3": note },
      khatams: { "1": [[1, 6]], "2": [[1, 7]], "3": [], "4": [] },
      review: { ...local.review, "1:1": incoming.review["1:1"], "1:3": incoming.review["1:3"] },
    });
    expect(serializeLocalBackup(local)).toBe(before);
    const repeated = mergeLocalBackup(result.data, incoming);
    expect(repeated.preview).toEqual({
      bookmarks: { added: 0, updated: 0, unchanged: 2 },
      notes: { added: 0, updated: 0, unchanged: 3 },
      khatams: { added: 0, updated: 0, unchanged: 3 },
      review: { added: 0, updated: 0, unchanged: 3 },
      unscheduled: 0,
    });
    expect(repeated.data.bookmarks).toBe(result.data.bookmarks);
    expect(repeated.data.notes).toBe(result.data.notes);
    expect(repeated.data.khatams).toBe(result.data.khatams);
    expect(repeated.data.review).toBe(result.data.review);
  });

  test("keeps a Murajaah entry when its timestamp is equal to or newer than the tombstone", () => {
    const local = backup({
      review: {
        "1:1": { ...review, updatedAt: 20 },
        "1:2": { deleted: true, updatedAt: 20 },
      },
    });
    const incoming = backup({
      review: {
        "1:1": { deleted: true, updatedAt: 20 },
        "1:2": { ...review, updatedAt: 21 },
      },
    });
    const { data, preview } = mergeLocalBackup(local, incoming);
    expect(data.review).toEqual({ "1:1": local.review["1:1"], "1:2": incoming.review["1:2"] });
    expect(preview.review).toEqual({ added: 0, updated: 1, unchanged: 1 });
    expect(preview.unscheduled).toBe(0);
  });
});
