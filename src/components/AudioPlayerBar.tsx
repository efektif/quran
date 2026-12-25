"use client";

import type { ReactNode } from "react";

import type { AudioPlayer } from "../lib/audio";
import { useQuranStore } from "../lib/store";
import type { Surah } from "../lib/types";
import { CloseIcon, NextIcon, PrevIcon } from "./icons";

interface AudioPlayerBarProps {
  audio: AudioPlayer;
  surah: Surah;
  /** In-flow at the bottom of the Scroll reader instead of fixed to the viewport. */
  docked?: boolean;
}

export function AudioPlayerBar({ audio, surah, docked = false }: AudioPlayerBarProps) {
  const autoAdvance = useQuranStore((state) => state.audioAutoAdvance);
  const setAutoAdvance = useQuranStore((state) => state.setAudioAutoAdvance);
  const ayah = audio.currentAyah;

  if (ayah === null) return null;

  return (
    <div
      className={`on-chrome border-t-[3px] border-double border-gold/70 bg-chrome text-on-chrome ${
        docked ? "shrink-0" : "fixed inset-x-0 bottom-0 z-30"
      }`}
      role="region"
      aria-label="Pemutar audio"
    >
      <div className="mx-auto flex h-16 w-full max-w-3xl items-center gap-2 px-4">
        <div className="min-w-0 flex-1">
          {audio.failed ? (
            <p className="text-xs leading-5" role="alert">
              Audio ayat {ayah} gagal dimuat. Periksa koneksi internet.
            </p>
          ) : (
            <>
              <p className="truncate text-sm font-medium">
                {surah.englishName} · Ayat {ayah}
                <span className="ml-2 text-xs text-on-chrome/80">
                  {audio.state === "loading" ? "Memuat…" : "Alafasy"}
                </span>
              </p>
              <label className="inline-flex min-h-6 items-center gap-1.5 text-xs text-on-chrome/85 select-none">
                <input
                  type="checkbox"
                  checked={autoAdvance}
                  onChange={(event) => setAutoAdvance(event.target.checked)}
                  className="h-4 w-4 accent-[var(--gold)]"
                />
                Lanjut otomatis
              </label>
            </>
          )}
        </div>

        {audio.failed ? (
          <button
            type="button"
            onClick={() => audio.play(ayah)}
            className="motion-fade h-11 shrink-0 rounded-sm border border-on-chrome/40 px-3 text-sm font-semibold hover:bg-on-chrome/10"
          >
            Coba lagi
          </button>
        ) : (
          <>
            <BarButton onClick={audio.prev} disabled={ayah <= 1} label="Ayat sebelumnya">
              <PrevIcon />
            </BarButton>
            <BarButton
              onClick={audio.next}
              disabled={ayah >= surah.numberOfAyahs}
              label="Ayat berikutnya"
            >
              <NextIcon />
            </BarButton>
          </>
        )}
        <BarButton onClick={audio.stop} label="Tutup pemutar">
          <CloseIcon />
        </BarButton>
      </div>
    </div>
  );
}

function BarButton({
  children,
  label,
  onClick,
  disabled,
}: {
  children: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="motion-fade flex h-11 w-11 shrink-0 items-center justify-center rounded-sm hover:bg-on-chrome/10 disabled:opacity-40"
    >
      {children}
    </button>
  );
}
