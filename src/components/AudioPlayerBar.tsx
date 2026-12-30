"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import type { AudioPlayer } from "../lib/audio";
import { LOOP_CHOICES, repeatCaption, type LoopCount } from "../lib/audioRepeat";
import { useQuranStore } from "../lib/store";
import type { Surah } from "../lib/types";
import { CloseIcon, NextIcon, PrevIcon, RepeatIcon } from "./icons";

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
  const { repeat } = audio;

  if (ayah === null) return null;

  return (
    <div
      className={`on-chrome border-t-[3px] border-double border-gold/70 bg-chrome text-on-chrome ${
        docked ? "relative z-30 shrink-0" : "fixed inset-x-0 bottom-0 z-30"
      }`}
      role="region"
      aria-label="Pemutar audio"
    >
      <div className="relative mx-auto flex h-16 w-full max-w-3xl items-center px-2 sm:gap-2 sm:px-4">
        <div className="min-w-0 flex-1">
          {audio.failed ? (
            <p className="text-xs leading-5" role="alert">
              Audio ayat {ayah} gagal dimuat. Periksa koneksi internet.
            </p>
          ) : (
            <>
              <p className="truncate text-sm font-medium">
                <span className="max-[359px]:hidden">{surah.englishName} · </span>
                Ayat {ayah}
                <span className="ml-2 text-xs text-on-chrome/80">
                  {audio.state === "loading" ? "Memuat…" : "Alafasy"}
                </span>
              </p>
              {repeat ? (
                <p className="min-h-6 truncate text-xs leading-6 tabular-nums">
                  <span className="sr-only">Murajaah </span>
                  {repeatCaption(repeat)}
                </p>
              ) : (
                <label className="inline-flex min-h-6 items-center gap-1.5 text-xs whitespace-nowrap text-on-chrome/85 select-none">
                  <input
                    type="checkbox"
                    checked={autoAdvance}
                    onChange={(event) => setAutoAdvance(event.target.checked)}
                    className="h-4 w-4 accent-[var(--gold)]"
                  />
                  Lanjut otomatis
                </label>
              )}
            </>
          )}
        </div>

        <MurajaahMenu audio={audio} ayah={ayah} totalAyahs={surah.numberOfAyahs} />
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
            <BarButton
              onClick={audio.prev}
              disabled={ayah <= (repeat?.startAyah ?? 1)}
              label="Ayat sebelumnya"
            >
              <PrevIcon />
            </BarButton>
            <BarButton
              onClick={audio.next}
              disabled={ayah >= (repeat?.endAyah ?? surah.numberOfAyahs)}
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

/** Range repeat for memorising. Stays mounted beside the player's controls. */
function MurajaahMenu({
  audio,
  ayah,
  totalAyahs,
}: {
  audio: AudioPlayer;
  ayah: number;
  totalAyahs: number;
}) {
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState({ start: 1, end: 1 });
  const [loops, setLoops] = useState<LoopCount>(3);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLFormElement>(null);
  const { repeat } = audio;

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const toggle = () => {
    if (!open) {
      // Taken on opening, so playback moving on does not change the fields.
      setRange({
        start: repeat?.startAyah ?? ayah,
        end: repeat?.endAyah ?? Math.min(ayah + 4, totalAyahs),
      });
      if (repeat) setLoops(repeat.targetLoops);
    }
    setOpen(!open);
  };

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector("select")?.focus();
    const outside = (target: EventTarget | null) =>
      !panelRef.current?.contains(target as Node) && !buttonRef.current?.contains(target as Node);
    const onPointerOrFocus = (event: Event) => {
      if (outside(event.target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerOrFocus);
    document.addEventListener("focusin", onPointerOrFocus);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerOrFocus);
      document.removeEventListener("focusin", onPointerOrFocus);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    audio.startRepeat(range.start, range.end, loops);
    close();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-label="Murajaah: ulangi rentang ayat"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`motion-fade flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border hover:bg-on-chrome/10 ${
          repeat ? "border-gold bg-on-chrome/10" : "border-transparent"
        }`}
      >
        <RepeatIcon />
      </button>

      {open ? (
        <form
          ref={panelRef}
          onSubmit={submit}
          role="dialog"
          aria-label="Murajaah"
          // Focusable, so a press on its own text does not move focus outside and close it.
          tabIndex={-1}
          className="popover-in off-chrome absolute right-4 bottom-full mb-2 max-h-[calc(100dvh-var(--header-h)-6rem)] w-72 max-w-[calc(100%-2rem)] origin-bottom-right overflow-y-auto overscroll-contain rounded-sm border border-border bg-base p-3 text-text"
        >
          <p className="label-caps">Murajaah · Ulangi ayat</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <AyahSelect
              label="Dari ayat"
              value={range.start}
              total={totalAyahs}
              onChange={(start) => setRange({ start, end: Math.max(start, range.end) })}
            />
            <AyahSelect
              label="Sampai ayat"
              value={range.end}
              total={totalAyahs}
              onChange={(end) => setRange({ start: Math.min(end, range.start), end })}
            />
          </div>

          <fieldset className="mt-3">
            <legend className="text-xs text-muted">Jumlah putaran</legend>
            <div className="mt-1 grid grid-cols-4 gap-1">
              {LOOP_CHOICES.map((choice) => (
                <label
                  key={choice}
                  className="motion-fade flex min-h-11 cursor-pointer items-center justify-center rounded-sm border border-border text-sm font-semibold tabular-nums has-checked:border-primary has-checked:bg-surface has-checked:text-primary has-focus-visible:outline-2 has-focus-visible:outline-primary"
                >
                  <input
                    type="radio"
                    name="murajaah-loops"
                    className="sr-only"
                    checked={loops === choice}
                    onChange={() => setLoops(choice)}
                    aria-label={choice === "infinite" ? "Terus-menerus" : `${choice} kali`}
                  />
                  <span aria-hidden>{choice === "infinite" ? "∞" : `${choice}×`}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <button
            type="submit"
            className="motion-fade mt-3 min-h-11 w-full rounded-sm border border-primary px-3 text-sm font-semibold text-primary hover:bg-surface"
          >
            Mulai murajaah
          </button>
          {repeat ? (
            <button
              type="button"
              onClick={() => {
                audio.endRepeat();
                close();
              }}
              className="motion-fade mt-1 min-h-11 w-full rounded-sm px-3 text-sm font-medium text-muted hover:text-text"
            >
              Akhiri murajaah
            </button>
          ) : null}
        </form>
      ) : null}
    </>
  );
}

function AyahSelect({
  label,
  value,
  total,
  onChange,
}: {
  label: string;
  value: number;
  total: number;
  onChange: (ayah: number) => void;
}) {
  return (
    <label className="text-xs text-muted">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-1 block min-h-11 w-full rounded-sm border border-border bg-base px-2 text-base text-text tabular-nums"
      >
        {Array.from({ length: total }, (_, index) => (
          <option key={index + 1} value={index + 1}>
            {index + 1}
          </option>
        ))}
      </select>
    </label>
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
