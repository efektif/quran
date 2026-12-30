"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, type RefObject } from "react";

import { useAudioPlayer } from "../lib/audio";
import { BISMILLAH_TRANSLITERATION } from "../lib/constants";
import { dayKey } from "../lib/khatamPlanner";
import { useHasHydrated, useQuranStore, useReaderPositionStore } from "../lib/store";
import { shouldIgnoreShortcut } from "../lib/shortcuts";
import { REVISIT_EVENT } from "../lib/openSearchOverlay";
import { getInitialVerseIndex } from "../utils/reader";
import { AyahCard } from "./AyahCard";
import { AyahScrollCard } from "./AyahScrollCard";
import { AudioPlayerBar } from "./AudioPlayerBar";
import { AyahToolbar } from "./AyahToolbar";
import { SurahTitle } from "./SurahTitle";
import type { Surah, SurahMeta } from "../lib/types";

interface SurahReaderProps {
  surah: Surah;
  prev: SurahMeta | null;
  next: SurahMeta | null;
}

const BISMILLAH_ARABIC = "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ";

export function SurahReader({ surah, prev, next }: SurahReaderProps) {
  const hydrated = useHasHydrated();
  const readingMode = useQuranStore((state) => state.readingMode);

  // The Scroll toolbar follows the ayah on screen. Mushaf has no such
  // toolbar, so it stays constant there and scrolling does not re-render.
  const currentIndex = useReaderPositionStore((position) =>
    readingMode === "pager" && position?.surah === surah.number
      ? getInitialVerseIndex(position.ayah, surah.ayahs.length)
      : 0,
  );

  const audio = useAudioPlayer(surah.number, surah.numberOfAyahs);

  const pagerRef = useRef<HTMLDivElement>(null);
  // Live reading position (0-based). A ref, so mode switches and shortcuts
  // read the latest value; surah.ayahs.length is the Scroll end page.
  const positionRef = useRef(0);

  const scrollToIndex = useCallback(
    (index: number, behavior: ScrollBehavior = "auto") => {
      const target =
        readingMode === "pager"
          ? pagerRef.current?.children[index]
          : document.getElementById(`ayah-${surah.number}-${index + 1}`);
      target?.scrollIntoView({ block: "start", behavior });
    },
    [readingMode, surah.number],
  );

  // Pager: let audio (auto-)advance drive the feed. Only audio-position
  // changes scroll the list — a user swipe that changes the position must
  // never snap back to the playing ayah.
  const lastAudioAyah = useRef<number | null>(null);
  useEffect(() => {
    const ayah = audio.currentAyah;
    if (
      readingMode === "pager" &&
      ayah !== null &&
      ayah !== lastAudioAyah.current &&
      ayah - 1 !== positionRef.current
    ) {
      scrollToIndex(ayah - 1, smoothBehavior());
    }
    lastAudioAyah.current = ayah;
  }, [audio.currentAyah, readingMode, scrollToIndex]);

  // J/K move between ayat in both modes; arrows page the Scroll feed.
  useEffect(() => {
    if (!hydrated) return;
    const pager = readingMode === "pager";
    const lastIndex = pager ? surah.ayahs.length : surah.ayahs.length - 1;
    const onKeyDown = (event: KeyboardEvent) => {
      if (shouldIgnoreShortcut(event)) return;
      const key = event.key.toLowerCase();
      const letter = useQuranStore.getState().keyboardShortcuts && !event.shiftKey;
      const arrow = pager && !event.shiftKey;
      let step = 0;
      if ((letter && key === "j") || (arrow && (key === "arrowdown" || key === "pagedown"))) {
        step = 1;
      } else if ((letter && key === "k") || (arrow && (key === "arrowup" || key === "pageup"))) {
        step = -1;
      }
      if (step === 0) return;
      event.preventDefault();

      // Arrows read through an ayah taller than the screen before leaving it.
      const feed = pagerRef.current;
      const page = feed?.children[positionRef.current];
      if (pager && key !== "j" && key !== "k" && feed && page) {
        const view = feed.getBoundingClientRect();
        const box = page.getBoundingClientRect();
        const hidden = step > 0 ? box.bottom - view.bottom : view.top - box.top;
        if (box.height > view.height + 4 && hidden > 4) {
          feed.scrollBy({
            top: step * Math.min(hidden, view.height * 0.8),
            behavior: smoothBehavior(),
          });
          return;
        }
      }

      const target = Math.min(Math.max(positionRef.current + step, 0), lastIndex);
      // Set now, so quick repeats advance while the smooth scroll is running.
      positionRef.current = target;
      scrollToIndex(target, smoothBehavior());
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hydrated, readingMode, scrollToIndex, surah.ayahs.length]);

  const showBismillah = surah.number !== 1 && surah.number !== 9;

  // Keep useSearchParams() isolated behind its own Suspense boundary so the
  // surah title, Arabic verses, and Indonesian translation prerender cleanly.
  // Nothing records progress until this mounts: that takes the saved reading
  // mode (hydrated) and a resolved ?ayat= (Suspense).
  const positionTracker = hydrated ? (
    <Suspense fallback={null}>
      <ReadingPositionTracker
        surahNumber={surah.number}
        verseCount={surah.ayahs.length}
        pagerRef={pagerRef}
        positionRef={positionRef}
        scrollToIndex={scrollToIndex}
        tracksKhatam={audio.tracksKhatam}
      />
    </Suspense>
  ) : null;

  if (readingMode === "pager") {
    const currentAyah = surah.ayahs[currentIndex];
    return (
      <>
        {positionTracker}
        <div className="fixed inset-x-0 top-[var(--header-h)] bottom-0 flex flex-col">
          <div className="mx-auto w-full max-w-3xl px-4">
            <SurahTitle surah={surah}>
              <ReadingModeToggle />
            </SurahTitle>
          </div>

          <div
            ref={pagerRef}
            data-testid="verse-list"
            role="region"
            aria-label={`Ayat ${surah.englishName}`}
            tabIndex={0}
            className="pager-scroll min-h-0 flex-1 overflow-y-auto focus-visible:-outline-offset-2"
          >
            {surah.ayahs.map((ayah, index) => (
              <section
                key={ayah.numberInSurah}
                data-ayah-block
                data-index={index}
                className="pager-page mx-auto flex min-h-full w-full max-w-3xl flex-col px-4"
                aria-label={`Ayat ${ayah.numberInSurah}`}
              >
                {index === 0 && showBismillah ? <Bismillah /> : null}
                <AyahScrollCard ayah={ayah} />
              </section>
            ))}
            <div
              data-ayah-block
              data-index={surah.ayahs.length}
              className="pager-page mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-4"
            >
              <p className="py-4 text-center font-display text-lg font-bold text-text">
                Tamat {surah.englishName}
              </p>
              <SurahNav prev={prev} next={next} />
            </div>
          </div>

          <AyahToolbar
            surah={surah}
            ayah={currentAyah}
            audioState={audio.stateFor(currentAyah.numberInSurah)}
            onPlayAudio={() => audio.toggle(currentAyah.numberInSurah)}
          />
          <AudioPlayerBar audio={audio} surah={surah} docked />
        </div>
      </>
    );
  }

  return (
    <>
      {positionTracker}
      <div>
        <div className="border-b border-border">
          <SurahTitle surah={surah}>
            <ReadingModeToggle />
          </SurahTitle>
        </div>

        {showBismillah ? <Bismillah /> : null}

        <div className={`flex flex-col gap-4 ${showBismillah ? "" : "pt-4"}`}>
          {surah.ayahs.map((ayah, index) => (
            <div
              key={ayah.numberInSurah}
              id={`ayah-${surah.number}-${ayah.numberInSurah}`}
              data-ayah-block
              data-index={index}
            >
              <AyahCard
                surah={surah}
                ayah={ayah}
                audioState={audio.stateFor(ayah.numberInSurah)}
                onPlayAudio={() => audio.toggle(ayah.numberInSurah)}
              />
            </div>
          ))}
        </div>

        <SurahNav prev={prev} next={next} />
        <AudioPlayerBar audio={audio} surah={surah} />
      </div>
    </>
  );
}

interface ReadingPositionTrackerProps {
  surahNumber: number;
  verseCount: number;
  pagerRef: RefObject<HTMLDivElement | null>;
  positionRef: RefObject<number>;
  scrollToIndex: (index: number, behavior?: ScrollBehavior) => void;
  tracksKhatam: () => boolean;
}

/**
 * Opens the ayah in ?ayat= and records reading progress from there. Both live
 * here so progress cannot be observed before the requested ayah is known.
 */
function ReadingPositionTracker({
  surahNumber,
  verseCount,
  pagerRef,
  positionRef,
  scrollToIndex,
  tracksKhatam,
}: ReadingPositionTrackerProps) {
  const readingMode = useQuranStore((state) => state.readingMode);
  const setLastViewed = useQuranStore((state) => state.setLastViewed);
  const logAyahRead = useQuranStore((state) => state.logAyahRead);
  const requestedAyah = Number(useSearchParams().get("ayat") ?? "1");
  const initialIndex = getInitialVerseIndex(requestedAyah, verseCount);

  const markViewed = useCallback(
    (ayahNumber: number) => {
      const previous = useReaderPositionStore.getState();
      useReaderPositionStore.setState({ surah: surahNumber, ayah: ayahNumber }, true);
      // Murajaah moves the feed back and forth; none of that is plan progress.
      if (previous && tracksKhatam()) {
        const position = { surah: surahNumber, ayah: ayahNumber };
        useQuranStore.getState().trackKhatamPlan(previous, position, dayKey());
      }
      setLastViewed(surahNumber, ayahNumber);
      logAyahRead(surahNumber, ayahNumber, dayKey());
    },
    [surahNumber, setLastViewed, logAyahRead, tracksKhatam],
  );

  // Requested ayah (deep link, resume, search). Declared before the
  // observer below, so the position is set and scrolled to before it starts.
  useEffect(() => {
    positionRef.current = initialIndex;
    markViewed(initialIndex + 1);
  }, [initialIndex, markViewed, positionRef]);

  // Bring the position into view on load, on a new ?ayat= and on mode switch.
  useEffect(() => {
    if (positionRef.current === 0) return;
    const index = positionRef.current;
    scrollToIndex(index);
    // The Arabic face can still be loading and reflow the text above; settle
    // once it is in, unless the reader has already moved on.
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled && positionRef.current === index) scrollToIndex(index);
    });
    return () => {
      cancelled = true;
    };
  }, [initialIndex, positionRef, scrollToIndex]);

  // Jumping again to the ayah already in the URL is not a navigation.
  useEffect(() => {
    const onRevisit = () => {
      positionRef.current = initialIndex;
      scrollToIndex(initialIndex);
    };
    window.addEventListener(REVISIT_EVENT, onRevisit);
    return () => window.removeEventListener(REVISIT_EVENT, onRevisit);
  }, [initialIndex, positionRef, scrollToIndex]);

  // Track the ayah being read. Pager watches the viewport's center line, so
  // ayat taller than the screen count too; mushaf takes the topmost ayah in a
  // band below the sticky header.
  useEffect(() => {
    const pager = readingMode === "pager";
    const visible = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.index);
          if (entry.isIntersecting) visible.add(index);
          else visible.delete(index);
        }
        if (visible.size === 0) return;
        const index = Math.min(...visible);
        positionRef.current = index;
        if (index >= verseCount) return;
        markViewed(index + 1);
      },
      pager
        ? { root: pagerRef.current, rootMargin: "-50% 0px -50% 0px" }
        : { rootMargin: "-100px 0px -60% 0px" },
    );
    document.querySelectorAll("[data-ayah-block]").forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [readingMode, markViewed, pagerRef, positionRef, verseCount]);

  return null;
}

function ReadingModeToggle() {
  const readingMode = useQuranStore((state) => state.readingMode);
  const setReadingMode = useQuranStore((state) => state.setReadingMode);
  return (
    <div
      className="flex shrink-0 items-center gap-1 rounded-sm border border-border bg-surface p-1"
      role="group"
      aria-label="Mode bacaan"
    >
      {(["mushaf", "pager"] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          onClick={() => setReadingMode(mode)}
          aria-pressed={readingMode === mode}
          className={`motion-fade min-h-9 rounded-sm border px-3 text-sm font-semibold ${
            readingMode === mode
              ? "border-border bg-base text-text"
              : "border-transparent text-muted hover:text-text"
          }`}
        >
          {mode === "mushaf" ? "Mushaf" : "Scroll"}
        </button>
      ))}
    </div>
  );
}

function Bismillah() {
  return (
    <div className="my-4 rounded-sm border-[3px] border-double border-gold/70 bg-base py-6 text-center">
      <p className="font-arabic text-3xl leading-loose text-arabic" dir="rtl" lang="ar">
        {BISMILLAH_ARABIC}
      </p>
      <p className="mt-1 text-xs text-muted italic">{BISMILLAH_TRANSLITERATION}</p>
    </div>
  );
}

function SurahNav({ prev, next }: Pick<SurahReaderProps, "prev" | "next">) {
  return (
    <nav
      className="flex items-center justify-between gap-3 border-t-[3px] border-double border-border py-4"
      aria-label="Navigasi surah"
    >
      {prev ? (
        <Link
          href={`/surah/${prev.number}/`}
          className="motion-fade inline-flex min-h-11 items-center rounded-sm border border-border bg-base px-3 text-sm font-medium text-text hover:border-primary"
        >
          ← {prev.englishName}
        </Link>
      ) : (
        <span />
      )}
      {next ? (
        <Link
          href={`/surah/${next.number}/`}
          className="motion-fade inline-flex min-h-11 items-center rounded-sm border border-border bg-base px-3 text-sm font-medium text-text hover:border-primary"
        >
          {next.englishName} →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

function smoothBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}
