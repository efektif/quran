"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";

import { SURAH_INDEX } from "../data/surah-index";
import { useAudioPlayer } from "../lib/audio";
import { resolveTranslation, translationLabel } from "../lib/ayahDisplay";
import {
  enroll,
  intervalFor,
  parseSchedule,
  rate,
  readAyahText,
  restore,
  REVIEW_STORAGE_KEY,
  serializeSchedule,
  today,
  unenroll,
  type DueAyah,
  type ReviewAyahText,
  type ReviewEntry,
  type ReviewQueue,
  type ReviewRating,
  type ReviewSchedule,
  type ScheduleIssue,
} from "../lib/reviewSchedule";
import { useQuranStore } from "../lib/store";
import { AudioPlayerBar } from "./AudioPlayerBar";

// --- The schedule in this browser -------------------------------------------

const listeners = new Set<() => void>();
/** Held here when storage is blocked or full, so reviewing still works. */
let unsaved: string | null = null;

function readRaw(): string | null {
  if (unsaved !== null) return unsaved;
  try {
    return localStorage.getItem(REVIEW_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Always starts from what is stored now, so another tab's ratings are kept. */
function update(change: (schedule: ReviewSchedule) => ReviewSchedule) {
  const { schedule } = parseSchedule(readRaw());
  const next = change(schedule);
  if (next === schedule) return;
  const raw = serializeSchedule(next);
  try {
    localStorage.setItem(REVIEW_STORAGE_KEY, raw);
    unsaved = null;
  } catch {
    unsaved = raw;
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** The local day, looked at again when the reader comes back to the tab. */
function subscribeDay(listener: () => void) {
  const events = ["focus", "pageshow"];
  events.forEach((event) => window.addEventListener(event, listener));
  document.addEventListener("visibilitychange", listener);
  return () => {
    events.forEach((event) => window.removeEventListener(event, listener));
    document.removeEventListener("visibilitychange", listener);
  };
}

export interface ReviewState {
  schedule: ReviewSchedule;
  issue: ScheduleIssue | null;
  day: string;
  unsaved: boolean;
  enroll: (keys: readonly string[]) => void;
  unenroll: (key: string) => void;
  restore: (key: string, entry: ReviewEntry) => void;
  /** The days until the ayah returns, or null when the rating did not count. */
  rate: (key: string, rating: ReviewRating) => number | null;
}

const actions: Pick<ReviewState, "enroll" | "unenroll" | "restore" | "rate"> = {
  enroll: (keys) => update((schedule) => enroll(schedule, keys, today())),
  unenroll: (key) => update((schedule) => unenroll(schedule, key)),
  restore: (key, entry) => update((schedule) => restore(schedule, key, entry)),
  rate: (key, rating) => {
    let days: number | null = null;
    update((schedule) => {
      const result = rate(schedule, key, rating, today());
      if (result._tag !== "Rated") return schedule;
      days = result.intervalDays;
      return result.schedule;
    });
    return days;
  },
};

export function useReviewSchedule(): ReviewState {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const day = useSyncExternalStore(
    subscribeDay,
    () => today(),
    () => "",
  );
  const parsed = useMemo(() => parseSchedule(raw), [raw]);
  return { ...parsed, ...actions, day, unsaved: unsaved !== null };
}

// --- The panel --------------------------------------------------------------

const DAY_FORMAT = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

export const formatDay = (day: string) => DAY_FORMAT.format(new Date(`${day}T00:00:00Z`));

interface DailyReviewProps {
  review: ReviewState;
  queue: ReviewQueue;
}

export function DailyReview({ review, queue }: DailyReviewProps) {
  const [status, setStatus] = useState("");
  // Set by a rating, so focus follows the reader to the next card.
  const followRef = useRef(false);
  const current = queue.due[0];

  const onRate = (item: DueAyah, rating: ReviewRating) => {
    const days = review.rate(item.key, rating);
    followRef.current = true;
    setStatus(
      days === null
        ? "Ayat ini sudah dinilai."
        : `${SURAH_INDEX[item.surah - 1].englishName} ayat ${item.ayah} kembali ${days} hari lagi.`,
    );
  };

  const focusIfFollowing = (element: HTMLElement | null) => {
    if (!element || !followRef.current) return;
    followRef.current = false;
    element.focus();
  };

  return (
    <section
      aria-labelledby="review-title"
      className="mt-4 rounded-sm border-[3px] border-double border-border bg-base p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="review-title" className="font-display text-lg font-bold text-text">
          Murajaah Harian
        </h2>
        <p className="text-xs text-muted tabular-nums">
          {queue.due.length} hari ini · {queue.scheduled} dijadwalkan
        </p>
      </div>

      {review.issue ? (
        <p role="alert" className="mt-2 text-xs leading-5 text-danger">
          {review.issue._tag === "Unreadable"
            ? "Jadwal tersimpan tidak bisa dibaca. Tambahkan lagi ayat yang ingin kamu hafal."
            : `${review.issue.count} data jadwal rusak dan dilewati. Sisanya aman.`}
        </p>
      ) : null}
      {review.unsaved ? (
        <p role="alert" className="mt-2 text-xs leading-5 text-danger">
          Penyimpanan browser penuh atau diblokir. Jadwal hilang saat halaman ditutup.
        </p>
      ) : null}

      {current ? (
        <ReviewCard
          key={`${current.key} ${current.due}`}
          item={current}
          onRate={(rating) => onRate(current, rating)}
          revealRef={focusIfFollowing}
        />
      ) : (
        <p ref={focusIfFollowing} tabIndex={-1} className="mt-3 text-sm leading-6 text-muted">
          {queue.scheduled === 0
            ? "Tekan “Jadwalkan” pada ayat di bawah. Ayat itu kembali setelah 1, 3, 7, 14, lalu 30 hari."
            : `Selesai untuk hari ini. Berikutnya ${queue.nextDay ? formatDay(queue.nextDay) : "besok"}.`}
        </p>
      )}

      <p role="status" className="sr-only">
        {status}
      </p>
    </section>
  );
}

const RATINGS: { rating: ReviewRating; label: string }[] = [
  { rating: "again", label: "Ulangi" },
  { rating: "good", label: "Lancar" },
  { rating: "easy", label: "Hafal" },
];

/** The second press of a double click lands on the next card: ignore it. */
const once = (action: () => void) => (event: MouseEvent) => {
  if (event.detail <= 1) action();
};

type Loaded = ReviewAyahText | "loading" | "failed";

/** Fetched as the card appears, so revealing it does not wait. */
function useAyahText(surah: number, ayah: number) {
  const [text, setText] = useState<Loaded>("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setText("loading");
    fetch(`/data/surah/${surah}.json`, { signal: controller.signal })
      .then(async (response) => {
        const data: unknown = response.ok ? await response.json() : null;
        setText(readAyahText(data, ayah) ?? "failed");
      })
      .catch(() => {
        if (!controller.signal.aborted) setText("failed");
      });
    return () => controller.abort();
  }, [surah, ayah, attempt]);

  return { text, retry: () => setAttempt((value) => value + 1) };
}

function ReviewCard({
  item,
  onRate,
  revealRef,
}: {
  item: DueAyah;
  onRate: (rating: ReviewRating) => void;
  revealRef: (element: HTMLButtonElement | null) => void;
}) {
  const meta = SURAH_INDEX[item.surah - 1];
  const note = useQuranStore((state) => state.notes[item.key]?.text);
  const { text, retry } = useAyahText(item.surah, item.ayah);
  const [revealed, setRevealed] = useState(false);
  const answerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (revealed) answerRef.current?.focus({ preventScroll: true });
  }, [revealed]);

  return (
    <div className="mt-3 border-t border-border pt-3">
      <h3 className="font-display text-base font-bold text-text">
        {meta.englishName} <span className="tabular-nums">· Ayat {item.ayah}</span>
      </h3>
      {note ? (
        <p className="mt-1 line-clamp-3 border-l-2 border-gold/50 pl-3 text-sm leading-6 wrap-anywhere whitespace-pre-wrap text-muted">
          {note}
        </p>
      ) : null}

      {revealed ? (
        <div ref={answerRef} tabIndex={-1} aria-label="Jawaban" role="group">
          <Answer item={item} text={text} onRetry={retry} />
          <div role="group" aria-label="Nilai hafalanmu" className="mt-3 grid grid-cols-3 gap-2">
            {RATINGS.map(({ rating, label }) => (
              <button
                key={rating}
                type="button"
                disabled={typeof text === "string"}
                onClick={once(() => onRate(rating))}
                className="motion-fade flex min-h-14 flex-col items-center justify-center rounded-sm border border-primary text-sm font-bold text-primary hover:bg-primary-soft disabled:opacity-50"
              >
                {label}
                <span className="text-xs font-normal text-muted tabular-nums">
                  {intervalFor(item.step, rating)} hr
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted">Baca dari hafalan, lalu cocokkan.</p>
          <button
            ref={revealRef}
            type="button"
            onClick={once(() => setRevealed(true))}
            className="motion-fade mt-2 min-h-12 w-full rounded-sm bg-primary px-4 text-sm font-bold text-on-primary"
          >
            Tampilkan Ayat
          </button>
        </>
      )}
    </div>
  );
}

function Answer({ item, text, onRetry }: { item: DueAyah; text: Loaded; onRetry: () => void }) {
  const meta = SURAH_INDEX[item.surah - 1];
  const idTranslation = useQuranStore((state) => state.idTranslation);
  const enTranslation = useQuranStore((state) => state.enTranslation);
  // Plays this one ayah as a Murajaah range: no auto-advance, no saved setting.
  const audio = useAudioPlayer(item.surah, meta.numberOfAyahs);

  if (text === "loading") {
    return (
      <p role="status" className="mt-3 min-h-40 text-sm text-muted">
        Memuat ayat…
      </p>
    );
  }
  if (text === "failed") {
    return (
      <div className="mt-3 min-h-40">
        <p role="alert" className="text-sm text-muted">
          Ayat gagal dimuat. Periksa koneksi internet.
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="motion-fade mt-2 min-h-11 rounded-sm border border-border px-3 text-sm font-semibold text-muted hover:text-text"
        >
          Coba lagi
        </button>
      </div>
    );
  }

  // A translation is part of the answer even for readers who hide them.
  const shown = [idTranslation, enTranslation].filter((id) => id !== null);
  const translations = shown.length > 0 ? shown : ["id.indonesian"];

  return (
    <div className="mt-3 min-h-40">
      <p
        dir="rtl"
        lang="ar"
        className="font-arabic text-right text-3xl leading-[2.2] wrap-anywhere text-arabic"
      >
        {text.text}
      </p>
      {translations.map((id) => (
        <div key={id} className="mt-3">
          <p className="label-caps mb-1">{translationLabel(id)}</p>
          <p lang={id.startsWith("en.") ? "en" : undefined} className="text-base leading-7 text-text">
            {resolveTranslation(text, id)}
          </p>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          audio.currentAyah === null ? audio.startRepeat(item.ayah, item.ayah, 3) : audio.stop()
        }
        className="motion-fade mt-3 min-h-11 w-full rounded-sm border border-border px-3 text-sm font-semibold text-muted hover:border-primary hover:text-text"
      >
        {audio.currentAyah === null ? "Putar audio · Murajaah 3×" : "Hentikan audio"}
      </button>
      {audio.currentAyah === null ? null : (
        <div className="review-audio">
          <AudioPlayerBar audio={audio} surah={meta} />
        </div>
      )}
    </div>
  );
}
