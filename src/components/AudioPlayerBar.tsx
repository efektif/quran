"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import type { AudioPlayer } from "../lib/audio";
import { LOOP_CHOICES, repeatCaption, type LoopCount } from "../lib/audioRepeat";
import {
  formatRemaining,
  PLAYBACK_SPEEDS,
  remainingMs,
  SLEEP_MODES,
  type SleepMode,
  type SleepTimer,
} from "../lib/audioTimer";
import { useQuranStore } from "../lib/store";
import type { SurahMeta } from "../lib/types";
import { CloseIcon, NextIcon, PrevIcon, RepeatIcon } from "./icons";

interface AudioPlayerBarProps {
  audio: AudioPlayer;
  surah: SurahMeta;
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
      <div className="relative mx-auto flex h-16 w-full max-w-3xl items-center px-1 min-[384px]:px-2 sm:gap-2 sm:px-4">
        <div className="min-w-0 flex-1">
          {audio.failed ? (
            <p className="text-xs leading-5" role="alert">
              Audio ayat {ayah} gagal dimuat.
              <span className="max-[383px]:sr-only"> Periksa koneksi internet.</span>
            </p>
          ) : (
            <>
              <p className="truncate text-sm font-medium">
                <span className="max-[383px]:hidden">{surah.englishName} · </span>
                Ayat {ayah}
                <span className="ml-2 text-xs text-on-chrome/80 max-[383px]:hidden">
                  {audio.state === "loading" ? "Memuat…" : "Alafasy"}
                </span>
              </p>
              {repeat ? (
                <p className="min-h-6 truncate text-xs leading-6 tabular-nums">
                  <span className="sr-only">Murajaah </span>
                  <span className="max-[383px]:sr-only">Ayat </span>
                  {repeatCaption(repeat).replace("Ayat ", "")}
                </p>
              ) : (
                <label className="inline-flex min-h-6 items-center gap-1.5 text-xs whitespace-nowrap text-on-chrome/85 select-none">
                  <input
                    type="checkbox"
                    checked={autoAdvance}
                    onChange={(event) => setAutoAdvance(event.target.checked)}
                    className="h-4 w-4 accent-[var(--gold)]"
                  />
                  <span>
                    <span className="max-[383px]:sr-only">Lanjut </span>
                    <span className="max-[383px]:capitalize">otomatis</span>
                  </span>
                </label>
              )}
            </>
          )}
        </div>

        <ListeningMenu audio={audio} />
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

/** Speed and Sleep Timer. The button keeps one size, whatever it shows. */
function ListeningMenu({ audio }: { audio: AudioPlayer }) {
  const { open, setOpen, buttonRef, panelRef } = usePopover("input:checked");
  const { speed, sleep } = audio;
  const timing = sleep.mode !== "off";

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(!open)}
        aria-label={`Kecepatan ${speed}× dan timer tidur${timing ? " (aktif)" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`motion-fade flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-sm border text-xs leading-4 font-semibold tabular-nums hover:bg-on-chrome/10 ${
          timing ? "border-gold bg-on-chrome/10" : "border-transparent"
        }`}
      >
        <span>{speed}×</span>
        {timing ? <SleepRemaining key={sleep.endsAt} sleep={sleep} /> : null}
      </button>

      {open ? (
        <dialog ref={panelRef} open aria-label="Kecepatan dan timer tidur" className={PANEL_CLASS}>
          <div tabIndex={-1} className="p-3">
            <fieldset>
              <legend className="label-caps">Kecepatan</legend>
              <div className="mt-1 grid grid-cols-3 gap-1">
                {PLAYBACK_SPEEDS.map((choice) => (
                  <Choice
                    key={choice}
                    name="audio-speed"
                    checked={speed === choice}
                    onChange={() => audio.setSpeed(choice)}
                  >
                    {choice}×
                  </Choice>
                ))}
              </div>
            </fieldset>

            <fieldset className="mt-3">
              <legend className="label-caps">Timer tidur</legend>
              <div className="mt-1 grid grid-cols-3 gap-1">
                {SLEEP_MODES.map((mode) => (
                  <Choice
                    key={mode}
                    name="sleep-timer"
                    checked={sleep.mode === mode}
                    onChange={() => audio.setSleep(mode)}
                    className={mode === "end-of-ayah" ? "col-span-2" : ""}
                  >
                    {SLEEP_LABELS[mode]}
                  </Choice>
                ))}
              </div>
            </fieldset>
          </div>
        </dialog>
      ) : null}
    </>
  );
}

const SLEEP_LABELS: Record<SleepMode, string> = {
  off: "Mati",
  "15m": "15 mnt",
  "30m": "30 mnt",
  "60m": "60 mnt",
  "end-of-ayah": "Akhir ayat",
};

/** Ticks here, so the countdown does not re-render the reader every second. */
function SleepRemaining({ sleep }: { sleep: SleepTimer }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(interval);
  }, []);

  return <span>{sleep.endsAt === null ? "Akhir" : formatRemaining(remainingMs(sleep, now))}</span>;
}

function Choice({
  children,
  name,
  checked,
  onChange,
  label,
  className = "",
}: {
  children: ReactNode;
  name: string;
  checked: boolean;
  onChange: () => void;
  label?: string;
  className?: string;
}) {
  return (
    <label
      className={`motion-fade flex min-h-11 cursor-pointer items-center justify-center rounded-sm border border-border text-sm font-semibold tabular-nums has-checked:border-primary has-checked:bg-surface has-checked:text-primary has-focus-visible:outline-2 has-focus-visible:outline-primary ${className}`}
    >
      <input
        type="radio"
        name={name}
        className="sr-only"
        checked={checked}
        onChange={onChange}
        aria-label={label}
      />
      <span aria-hidden={label ? true : undefined}>{children}</span>
    </label>
  );
}

const PANEL_CLASS =
  "popover-in off-chrome absolute top-auto right-4 bottom-full left-auto m-0 mb-2 max-h-[calc(100dvh-var(--header-h)-6rem)] w-72 max-w-[calc(100%-2rem)] origin-bottom-right overflow-y-auto overscroll-contain rounded-sm border border-border bg-base p-0 text-text";

/**
 * A popover above the bar: focuses `initialFocus` on opening, closes on an
 * outside press or focus, and on Escape, which returns focus to its button.
 */
function usePopover(initialFocus: string) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDialogElement>(null);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>(initialFocus)?.focus();
    const onPointerOrFocus = (event: Event) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !panelRef.current?.contains(target) &&
        !buttonRef.current?.contains(target)
      ) {
        setOpen(false);
      }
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
  }, [open, initialFocus]);

  return { open, setOpen, close, buttonRef, panelRef };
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
  const { open, setOpen, close, buttonRef, panelRef } = usePopover("select");
  const [range, setRange] = useState({ start: 1, end: 1 });
  const [loops, setLoops] = useState<LoopCount>(3);
  const { repeat } = audio;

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
        <dialog ref={panelRef} open aria-label="Murajaah" className={PANEL_CLASS}>
          {/* Focusable so pressing text in the panel keeps focus inside. */}
          <form onSubmit={submit} tabIndex={-1} className="p-3">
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
                  <Choice
                    key={choice}
                    name="murajaah-loops"
                    checked={loops === choice}
                    onChange={() => setLoops(choice)}
                    label={choice === "infinite" ? "Terus-menerus" : `${choice} kali`}
                  >
                    {choice === "infinite" ? "∞" : `${choice}×`}
                  </Choice>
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
        </dialog>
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
