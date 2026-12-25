"use client";

import type { ReactNode } from "react";

import type { AyahAudioState } from "../lib/audio";
import { TAFSIR_BASE_URL } from "../lib/constants";
import type { Ayah, Surah } from "../lib/types";
import { useAyahActions } from "../lib/useAyahActions";
import { BookIcon, BookmarkIcon, CopyIcon, PlayIcon, StopIcon } from "./icons";

interface AyahToolbarProps {
  surah: Surah;
  ayah: Ayah;
  audioState: AyahAudioState;
  onPlayAudio: () => void;
}

export function audioCaption(state: AyahAudioState): string {
  return state === "playing" ? "Berhenti" : state === "loading" ? "Memuat…" : "Dengar";
}

/** Accessible name; starts with the visible caption only where the two differ in wording. */
export function audioLabel(state: AyahAudioState, ayahNumber: number): string {
  if (state === "playing") return `Berhenti memutar audio ayat ${ayahNumber}`;
  if (state === "loading") return `Memuat… audio ayat ${ayahNumber}`;
  return `Dengar: Putar audio ayat ${ayahNumber}`;
}

/** Progress and actions for the ayah in focus; one bar for the whole Scroll feed. */
export function AyahToolbar({ surah, ayah, audioState, onPlayAudio }: AyahToolbarProps) {
  const { bookmarked, copied, toggleBookmark, copy } = useAyahActions(surah, ayah);

  return (
    <div className="shrink-0 border-t border-border bg-base">
      <div className="mx-auto flex w-full max-w-3xl items-center gap-1 px-4">
        <div className="min-w-0 flex-1">
          <p className="font-display text-sm font-bold whitespace-nowrap text-primary tabular-nums">
            {ayah.numberInSurah} / {surah.numberOfAyahs}
          </p>
          <p className="text-xs whitespace-nowrap text-muted">
            Juz {ayah.juz}
            <span className="hidden min-[400px]:inline"> · Hal. {ayah.page}</span>
          </p>
        </div>

        <ToolButton
          onClick={onPlayAudio}
          active={audioState !== "idle"}
          label={audioLabel(audioState, ayah.numberInSurah)}
          caption={audioCaption(audioState)}
        >
          {audioState === "idle" ? <PlayIcon /> : <StopIcon />}
        </ToolButton>
        <ToolButton
          onClick={toggleBookmark}
          active={bookmarked}
          label={bookmarked ? "Tersimpan, hapus bookmark ayat ini" : "Bookmark ayat ini"}
          caption={bookmarked ? "Tersimpan" : "Bookmark"}
        >
          <BookmarkIcon filled={bookmarked} />
        </ToolButton>
        <ToolButton
          onClick={copy}
          label={copied ? "Tersalin" : "Salin ayat dan terjemahan"}
          caption={copied ? "Tersalin" : "Salin"}
        >
          <CopyIcon />
        </ToolButton>
        <a
          href={`${TAFSIR_BASE_URL}/${surah.number}/${ayah.numberInSurah}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Baca tafsir ${surah.englishName} ayat ${ayah.numberInSurah} di quran.com`}
          className={toolClass}
        >
          <BookIcon />
          <span>Tafsir</span>
        </a>
      </div>
    </div>
  );
}

const toolClass =
  "motion-fade flex h-14 w-15 flex-col items-center justify-center gap-1 rounded-sm text-[11px] font-semibold text-muted hover:bg-surface hover:text-text";

function ToolButton({
  children,
  caption,
  onClick,
  label,
  active = false,
}: {
  children: ReactNode;
  caption: string;
  onClick: () => void;
  label: string;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={active ? toolClass.replace("text-muted", "text-primary") : toolClass}
    >
      {children}
      <span>{caption}</span>
    </button>
  );
}
