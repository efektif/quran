"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";

import { SURAH_INDEX } from "../data/surah-index";
import { useAudioPlayer } from "../lib/audio";
import { resolveTranslation, translationLabel } from "../lib/ayahDisplay";
import {
  intervalFor,
  readAyahText,
  type DueAyah,
  type ReviewAyahText,
  type ReviewQueue,
  type ReviewRating,
} from "../lib/reviewSchedule";
import { useQuranStore } from "../lib/store";
import { reviewSyncStatus, SETTINGS_KEY, syncSettings, useSyncStore } from "../lib/syncSettings";
import { formatDay, type ReviewState } from "../lib/useReviewSchedule";
import { AudioPlayerBar } from "./AudioPlayerBar";
import { ReviewStreak } from "./ReviewStreak";

function subscribeReviewSync(listener: () => void) {
  const unsubscribe = syncSettings.subscribe(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SETTINGS_KEY) {
      syncSettings.reload();
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    unsubscribe();
    window.removeEventListener("storage", onStorage);
  };
}

function readReviewSyncEnabled(): boolean {
  const settings = syncSettings.get();
  return settings.enabled && settings.categories.review;
}

// --- The panel --------------------------------------------------------------

interface DailyReviewProps {
  review: ReviewState;
  queue: ReviewQueue;
}

export function DailyReview({ review, queue }: DailyReviewProps) {
  const [status, setStatus] = useState("");
  const reviewSyncEnabled = useSyncExternalStore(
    subscribeReviewSync,
    readReviewSyncEnabled,
    () => false,
  );
  const reviewSyncLabel = useSyncStore(reviewSyncStatus);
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

      {queue.scheduled > 0 || review.activity.week.some((day) => day.done) ? (
        <ReviewStreak activity={review.activity} />
      ) : null}

      {reviewSyncEnabled ? (
        <p className="mt-1 min-h-5 truncate text-xs leading-5 text-muted">
          Sinkron jadwal: {reviewSyncLabel}
        </p>
      ) : null}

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
  const [attempt, setAttempt] = useState(0);
  const request = `${surah}:${ayah}:${attempt}`;
  const [result, setResult] = useState<{
    request: string;
    text: ReviewAyahText | "failed";
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/data/surah/${surah}.json`, { signal: controller.signal })
      .then((response): Promise<unknown> | null => (response.ok ? response.json() : null))
      .then((data) => {
        if (controller.signal.aborted) return;
        setResult({ request, text: readAyahText(data, ayah) ?? "failed" });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ request, text: "failed" });
      });
    return () => controller.abort();
  }, [surah, ayah, request]);

  const text: Loaded = result?.request === request ? result.text : "loading";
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
          <p
            lang={id.startsWith("en.") ? "en" : undefined}
            className="text-base leading-7 text-text"
          >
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
