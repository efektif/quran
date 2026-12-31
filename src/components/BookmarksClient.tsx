"use client";

import Link from "next/link";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";

import { SURAH_INDEX } from "../data/surah-index";
import { SURAH_NAMES_ID } from "../data/surah-names-id";
import { matchesAyah } from "../lib/notes";
import { reviewQueue, type ReviewEntry } from "../lib/reviewSchedule";
import { useHasHydrated, useQuranStore } from "../lib/store";
import type { NoteDraft } from "./AyahNoteEditor";
import { formatDay, useReviewSchedule, type ReviewState } from "../lib/useReviewSchedule";
import { DailyReview } from "./DailyReview";
import { DataBackup } from "./DataBackup";

const loadEditor = () => import("./AyahNoteEditor");
const AyahNoteEditor = lazy(async () => ({ default: (await loadEditor()).AyahNoteEditor }));

interface Entry {
  key: string;
  surah: number;
  ayah: number;
  /** Null when only a note or tags are left. */
  savedAt: number | null;
  note: string;
  tags: string[];
}

interface Toast {
  message: string;
  undo: () => void;
}

interface EntryActions {
  edit: (entry: Entry, trigger: HTMLElement) => void;
  remove: (entry: Entry) => void;
  removeNote: (entry: Entry) => void;
  toggleScheduled: (entry: Entry) => void;
}

const NO_TAGS: string[] = [];

/** Every ayah with a bookmark, a note or a tag. */
function useEntries(): Entry[] {
  const bookmarks = useQuranStore((state) => state.bookmarks);
  const notes = useQuranStore((state) => state.notes);
  const tags = useQuranStore((state) => state.tags);
  return useMemo(() => {
    const savedAt = new Map(
      bookmarks.map((item) => [`${item.surah}:${item.ayah}`, item.createdAt]),
    );
    const keys = new Set([...savedAt.keys(), ...Object.keys(notes), ...Object.keys(tags)]);
    return [...keys].map((key) => {
      const [surah, ayah] = key.split(":").map(Number);
      return {
        key,
        surah,
        ayah,
        savedAt: savedAt.get(key) ?? null,
        note: notes[key]?.text ?? "",
        tags: tags[key] ?? NO_TAGS,
      };
    });
  }, [bookmarks, notes, tags]);
}

/** Surahs with the most recently saved first, ayat in mushaf order. */
function groupBySurah(entries: Entry[]) {
  const groups = new Map<number, Entry[]>();
  for (const entry of [...entries].sort(
    (a, b) => (b.savedAt ?? -1) - (a.savedAt ?? -1) || a.surah - b.surah,
  )) {
    groups.set(entry.surah, [...(groups.get(entry.surah) ?? []), entry]);
  }
  return [...groups].flatMap(([surah, list]) => {
    const meta = SURAH_INDEX[surah - 1];
    return meta ? [{ meta, entries: list.sort((a, b) => a.ayah - b.ayah) }] : [];
  });
}

const surahNames = (surah: number): string[] => [
  SURAH_INDEX[surah - 1]?.englishName ?? "",
  ...(SURAH_NAMES_ID[surah - 1] ?? []),
];

const label = ({ surah, ayah }: Entry) => `${SURAH_INDEX[surah - 1].englishName} ${ayah}`;

const toggleSaved = (surah: number, ayah: number) =>
  useQuranStore.getState().toggleBookmark(surah, ayah);
const isSaved = (surah: number, ayah: number) =>
  useQuranStore.getState().bookmarks.some((b) => b.surah === surah && b.ayah === ayah);

export function BookmarksClient() {
  const hydrated = useHasHydrated();
  const entries = useEntries();
  const review = useReviewSchedule();
  const [toast, setToast] = useState<Toast | null>(null);
  const [editing, setEditing] = useState<{ surah: number; ayah: number } | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const drafts = useRef(new Map<string, NoteDraft>());

  // Fetched up front, so writing a note also works after going offline.
  useEffect(() => {
    loadEditor().catch(() => undefined);
  }, []);

  const remove = (entry: Entry) => {
    toggleSaved(entry.surah, entry.ayah);
    const kept = entry.note || entry.tags.length > 0 ? " Catatan & tag tetap ada." : "";
    setToast({
      message: `Bookmark ${label(entry)} dihapus.${kept}`,
      undo: () => {
        if (!isSaved(entry.surah, entry.ayah)) toggleSaved(entry.surah, entry.ayah);
      },
    });
  };

  const removeNote = (entry: Entry) => {
    const { setNote } = useQuranStore.getState();
    setNote(entry.surah, entry.ayah, "");
    drafts.current.delete(entry.key);
    setToast({
      message: `Catatan ${label(entry)} dihapus.`,
      undo: () => setNote(entry.surah, entry.ayah, entry.note),
    });
  };

  const toggleScheduled = (entry: Entry) => {
    const scheduled = review.schedule[entry.key];
    if (!scheduled) {
      review.enroll([entry.key]);
      setToast(null);
      return;
    }
    review.unenroll(entry.key);
    setToast({
      message: `${label(entry)} dikeluarkan dari jadwal.`,
      undo: () => review.restore(entry.key, scheduled),
    });
  };

  const edit = (entry: Entry, trigger: HTMLElement) => {
    triggerRef.current = trigger;
    setToast(null);
    setEditing({ surah: entry.surah, ayah: entry.ayah });
  };

  const closed = (key: string, draft: NoteDraft | null) => {
    if (draft) drafts.current.set(key, draft);
    else drafts.current.delete(key);
    setEditing(null);
    // Safari does not focus clicked buttons, and the row itself may be gone.
    const trigger = triggerRef.current;
    requestAnimationFrame(() => (trigger?.isConnected ? trigger : headingRef.current)?.focus());
  };

  const editingKey = editing ? `${editing.surah}:${editing.ayah}` : "";

  return (
    <div className="py-6">
      <h1 ref={headingRef} tabIndex={-1} className="font-display text-2xl font-bold text-text">
        Bookmark
      </h1>
      <DataBackup hydrated={hydrated} />

      {!hydrated ? (
        <p className="mt-6 text-sm text-muted" role="status">
          Memuat bookmark…
        </p>
      ) : (
        <BookmarkCollection
          entries={entries}
          review={review}
          actions={{ edit, remove, removeNote, toggleScheduled }}
        />
      )}

      {editing ? (
        <Suspense fallback={null}>
          <AyahNoteEditor
            key={editingKey}
            surah={editing.surah}
            ayah={editing.ayah}
            title={`${SURAH_INDEX[editing.surah - 1].englishName} ayat ${editing.ayah}`}
            draft={drafts.current.get(editingKey)}
            onClosed={(draft) => closed(editingKey, draft)}
          />
        </Suspense>
      ) : null}

      <div role="status" className="above-audio-bar fixed inset-x-0 bottom-0 z-30">
        {toast ? (
          <div className="border-t border-border bg-base">
            <div className="mx-auto flex min-h-14 w-full max-w-3xl items-center justify-between gap-3 px-4 py-1">
              <p className="min-w-0 text-sm text-text">{toast.message}</p>
              <button
                type="button"
                onClick={() => {
                  toast.undo();
                  setToast(null);
                }}
                className="motion-fade min-h-11 shrink-0 rounded-sm px-3 text-sm font-bold text-primary hover:bg-surface"
              >
                Urungkan
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function BookmarkCollection({
  entries,
  review,
  actions,
}: {
  entries: Entry[];
  review: ReviewState;
  actions: EntryActions;
}) {
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of entries.flatMap((entry) => entry.tags)) {
      counts.set(item, (counts.get(item) ?? 0) + 1);
    }
    return [...counts].sort(([a], [b]) => a.localeCompare(b));
  }, [entries]);
  // The last ayah of the chosen tag may be gone by now.
  const activeTag = tagCounts.some(([name]) => name === tag) ? tag : null;

  if (entries.length === 0) {
    return (
      <div className="mt-8 rounded-sm border border-border bg-base p-8 text-center">
        <p className="text-sm text-muted">
          Belum ada bookmark. Buka surah lalu tekan tombol Bookmark pada ayat mana pun.
        </p>
        <Link
          href="/"
          className="motion-fade mt-4 inline-flex min-h-11 items-center rounded-sm bg-primary px-4 text-sm font-bold text-on-primary"
        >
          Mulai membaca
        </Link>
      </div>
    );
  }

  const matchesTag = (entry: Entry) => activeTag === null || entry.tags.includes(activeTag);
  const groups = groupBySurah(
    entries.filter(
      (entry) =>
        matchesTag(entry) && matchesAyah(query, { ...entry, names: surahNames(entry.surah) }),
    ),
  );

  const bookmarks = entries.filter((entry) => entry.savedAt !== null);
  const queue = reviewQueue(
    review.schedule,
    new Set(bookmarks.map((entry) => entry.key)),
    review.day,
  );
  // Scheduling under a tag covers its bookmarks even when a search is active.
  const unscheduled = bookmarks
    .filter((entry) => matchesTag(entry) && !(entry.key in review.schedule))
    .map((entry) => entry.key);

  return (
    <>
      {bookmarks.length > 0 ? <DailyReview review={review} queue={queue} /> : null}
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label="Cari catatan, surah, atau ayat"
        placeholder="Cari catatan, surah, atau 2:255"
        className="mt-4 min-h-12 w-full rounded-sm border border-border bg-base px-3 text-base text-text placeholder:text-muted"
      />
      {tagCounts.length > 0 ? (
        <div role="group" aria-label="Saring menurut tag" className="mt-3 flex flex-wrap gap-2">
          <FilterPill
            name="Semua"
            count={entries.length}
            active={activeTag === null}
            onClick={() => setTag(null)}
          />
          {tagCounts.map(([name, count]) => (
            <FilterPill
              key={name}
              name={name}
              count={count}
              active={activeTag === name}
              onClick={() => setTag(activeTag === name ? null : name)}
            />
          ))}
        </div>
      ) : null}
      {bookmarks.length > 0 ? (
        <button
          type="button"
          // Stays focusable after use, so keyboard focus is not dropped.
          aria-disabled={unscheduled.length === 0}
          onClick={() => review.enroll(unscheduled)}
          className="motion-fade mt-3 min-h-11 w-full rounded-sm border border-border bg-base px-3 text-sm font-semibold break-all text-primary tabular-nums hover:border-primary aria-disabled:text-muted aria-disabled:hover:border-border"
        >
          {unscheduled.length === 0
            ? "Semua sudah dijadwalkan"
            : `Jadwalkan ${activeTag === null ? "semua" : `tag “${activeTag}”`} (${unscheduled.length})`}
        </button>
      ) : null}

      {groups.length === 0 ? (
        <p role="status" className="mt-8 text-center text-sm text-muted">
          Tidak ada yang cocok.
        </p>
      ) : (
        <div className="mt-6 flex flex-col gap-6">
          {groups.map((group) => (
            <section key={group.meta.number} aria-label={group.meta.englishName}>
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="font-display text-base font-bold text-text">
                  {group.meta.number}. {group.meta.englishName}
                </h2>
                <span className="font-arabic text-lg text-primary">{group.meta.name}</span>
              </div>
              <ul className="flex flex-col gap-2">
                {group.entries.map((entry) => (
                  <EntryRow
                    key={entry.key}
                    entry={entry}
                    surahName={group.meta.englishName}
                    onEdit={(trigger) => actions.edit(entry, trigger)}
                    onRemove={() => actions.remove(entry)}
                    onSave={() => toggleSaved(entry.surah, entry.ayah)}
                    onRemoveNote={() => actions.removeNote(entry)}
                    scheduled={review.schedule[entry.key]}
                    today={review.day}
                    onSchedule={() => actions.toggleScheduled(entry)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function FilterPill({
  name,
  count,
  active,
  onClick,
}: {
  name: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`motion-fade min-h-11 max-w-full rounded-sm border px-3 text-sm font-semibold break-all ${
        active
          ? "border-primary bg-primary-soft text-primary"
          : "border-border bg-base text-muted hover:border-primary hover:text-text"
      }`}
    >
      {name} <span className="tabular-nums">({count})</span>
    </button>
  );
}

const rowButton =
  "motion-fade min-h-12 shrink-0 rounded-sm px-2 text-sm font-semibold text-muted hover:text-text sm:px-3";

function EntryRow({
  entry,
  surahName,
  onEdit,
  onRemove,
  onSave,
  onRemoveNote,
  scheduled,
  today,
  onSchedule,
}: {
  entry: Entry;
  surahName: string;
  onEdit: (trigger: HTMLElement) => void;
  onRemove: () => void;
  onSave: () => void;
  onRemoveNote: () => void;
  scheduled: ReviewEntry | undefined;
  today: string;
  onSchedule: () => void;
}) {
  const where = `${surahName} ayat ${entry.ayah}`;
  const saved = entry.savedAt !== null;
  return (
    <li>
      <div className="flex items-center gap-1 sm:gap-2">
        <Link
          href={`/surah/${entry.surah}/?ayat=${entry.ayah}`}
          aria-label={`Buka ${where}`}
          className="motion-fade flex min-h-12 min-w-0 flex-1 items-center justify-between gap-2 rounded-sm border border-border bg-base px-3 py-2 hover:border-primary sm:px-4"
        >
          <span className="text-sm font-medium text-text">
            Ayat {entry.ayah}
            {!saved ? (
              <span className="block text-xs font-normal text-muted">Tanpa bookmark</span>
            ) : null}
          </span>
          <span className="text-muted" aria-hidden>
            →
          </span>
        </Link>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={(event) => onEdit(event.currentTarget)}
          aria-label={`Catatan dan tag ${where}`}
          className={rowButton}
        >
          Catatan
        </button>
        <button
          type="button"
          onClick={saved ? onRemove : onSave}
          aria-label={`${saved ? "Hapus bookmark" : "Bookmark lagi"} ${where}`}
          className={`${rowButton} w-21`}
        >
          {saved ? "Hapus" : "Bookmark"}
        </button>
      </div>

      {saved ? (
        <EntrySchedule where={where} scheduled={scheduled} today={today} onSchedule={onSchedule} />
      ) : null}
      <EntryNotes where={where} note={entry.note} tags={entry.tags} onRemoveNote={onRemoveNote} />
    </li>
  );
}

function EntrySchedule({
  where,
  scheduled,
  today,
  onSchedule,
}: {
  where: string;
  scheduled: ReviewEntry | undefined;
  today: string;
  onSchedule: () => void;
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-2 pl-3">
      <span className="min-w-0 text-xs text-muted tabular-nums">
        {scheduled
          ? `Murajaah: ${scheduled.due <= today ? "hari ini" : formatDay(scheduled.due)}`
          : "Belum dijadwalkan"}
      </span>
      <button
        type="button"
        onClick={onSchedule}
        aria-label={`${scheduled ? "Keluarkan dari jadwal" : "Jadwalkan"} ${where}`}
        className="motion-fade min-h-11 w-28 shrink-0 rounded-sm text-xs font-semibold text-primary hover:bg-surface"
      >
        {scheduled ? "Keluarkan" : "Jadwalkan"}
      </button>
    </div>
  );
}

function EntryNotes({
  where,
  note,
  tags,
  onRemoveNote,
}: {
  where: string;
  note: string;
  tags: string[];
  onRemoveNote: () => void;
}) {
  if (!note && tags.length === 0) return null;
  return (
    <div className="ml-2 border-l-2 border-gold/50 py-1 pl-3">
      {note ? (
        <p className="mt-1 line-clamp-4 text-sm leading-6 wrap-anywhere whitespace-pre-wrap text-text">
          {note}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {tags.map((item) => (
          <span
            key={item}
            className="max-w-full rounded-sm bg-primary-soft px-2 py-0.5 text-xs font-semibold break-all text-primary"
          >
            {item}
          </span>
        ))}
        {note ? (
          <button
            type="button"
            onClick={onRemoveNote}
            aria-label={`Hapus catatan ${where}`}
            className="motion-fade ml-auto min-h-11 rounded-sm px-2 text-xs font-semibold text-muted hover:text-text"
          >
            Hapus catatan
          </button>
        ) : null}
      </div>
    </div>
  );
}
