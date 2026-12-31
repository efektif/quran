"use client";

import Link from "next/link";

import { reviewQueue } from "../lib/reviewSchedule";
import { useHasHydrated, useQuranStore } from "../lib/store";
import { formatDay, useReviewSchedule } from "../lib/useReviewSchedule";
import { ReviewStreak } from "./ReviewStreak";

/** Today's Murajaah on the home page; absent until an ayah is scheduled. */
export function ReviewWidget() {
  const hydrated = useHasHydrated();
  const bookmarks = useQuranStore((state) => state.bookmarks);
  const { schedule, day, activity } = useReviewSchedule();

  // Sized by CSS, and only when the card is about to appear: see globals.css.
  if (!hydrated) return <div className="review-slot mt-4" aria-hidden />;

  const bookmarked = new Set(bookmarks.map((item) => `${item.surah}:${item.ayah}`));
  const { due, scheduled, nextDay } = reviewQueue(schedule, bookmarked, day);
  if (scheduled === 0) return null;
  const done = due.length === 0;

  return (
    <Link
      href="/bookmarks/"
      // Fixed height, matched by `.review-slot` in globals.css.
      className="motion-fade mt-4 flex min-h-30 flex-col justify-center rounded-sm border border-border bg-base px-4 py-2 hover:border-gold"
    >
      <span className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="label-caps block">Murajaah Hari Ini</span>
          <span className="block font-display text-base font-bold text-text tabular-nums">
            {done ? "Selesai hari ini" : `${due.length} ayat menunggu`}
          </span>
          {done && nextDay ? (
            <span className="block text-xs text-muted tabular-nums">
              Berikutnya {formatDay(nextDay)}
            </span>
          ) : null}
        </span>
        <span className="shrink-0 text-sm text-primary">{done ? "Lihat" : "Mulai"} →</span>
      </span>
      <ReviewStreak activity={activity} compact />
    </Link>
  );
}
