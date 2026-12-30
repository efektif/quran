"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  countsTowardKhatam,
  createRepeat,
  reduceRepeat,
  type LoopCount,
  type RepeatConfig,
} from "./audioRepeat";
import {
  createSleepTimer,
  hasExpired,
  loadSpeed,
  saveSpeed,
  SLEEP_OFF,
  transitionAfterAyah,
  type PlaybackSpeed,
  type SleepMode,
  type SleepTimer,
} from "./audioTimer";
import { useQuranStore } from "./store";

export type AyahAudioState = "idle" | "loading" | "playing";

/**
 * everyayah.com per-ayah MP3: surah and ayah zero-padded to 3 digits.
 * Reciter: Mishary Rashid Alafasy, 128kbps.
 */
export function buildAyahAudioUrl(surahNumber: number, ayahNumber: number): string {
  const s = String(surahNumber).padStart(3, "0");
  const a = String(ayahNumber).padStart(3, "0");
  return `https://everyayah.com/data/Alafasy_128kbps/${s}${a}.mp3`;
}

/** Both rates: loading a source resets `playbackRate` to the default one. */
function applySpeed(audio: HTMLAudioElement, speed: PlaybackSpeed): void {
  audio.defaultPlaybackRate = speed;
  audio.playbackRate = speed;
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

export interface AudioPlayer {
  currentAyah: number | null;
  state: AyahAudioState;
  failed: boolean;
  toggle: (ayahNumber: number) => void;
  play: (ayahNumber: number) => void;
  stop: () => void;
  next: () => void;
  prev: () => void;
  stateFor: (ayahNumber: number) => AyahAudioState;
  /** Active Murajaah range, or null. */
  repeat: RepeatConfig | null;
  startRepeat: (startAyah: number, endAyah: number, loops: LoopCount) => void;
  /** Leaves Murajaah; the current ayah keeps playing. */
  endRepeat: () => void;
  /** False during Murajaah. Current even before re-render, for observers. */
  tracksKhatam: () => boolean;
  speed: PlaybackSpeed;
  setSpeed: (speed: PlaybackSpeed) => void;
  /** Session-only; cleared whenever playback stops. */
  sleep: SleepTimer;
  setSleep: (mode: SleepMode) => void;
}

/** Shared per-ayah audio with auto-advance or range repeat within the surah. */
export function useAudioPlayer(surahNumber: number, ayahCount: number): AudioPlayer {
  const [currentAyah, setCurrentAyah] = useState<number | null>(null);
  const [state, setState] = useState<AyahAudioState>("idle");
  const [failed, setFailed] = useState(false);
  const elementRef = useRef<HTMLAudioElement | null>(null);
  // Cleanup for the listeners registered on the current element, kept so
  // stop()/superseding play()/unmount can remove every listener.
  const cleanupRef = useRef<(() => void) | null>(null);
  const [repeat, setRepeat] = useState<RepeatConfig | null>(null);
  // Read by the `ended` listener, which outlives the render that added it.
  const repeatRef = useRef<RepeatConfig | null>(null);

  // No window while prerendering; nothing shows the speed until the player opens.
  const [speed, setSpeedState] = useState<PlaybackSpeed>(() =>
    loadSpeed(typeof window === "undefined" ? undefined : window.localStorage),
  );
  const speedRef = useRef(speed);
  const [sleep, setSleepState] = useState(SLEEP_OFF);
  const sleepRef = useRef(sleep);

  const applySleep = useCallback((value: SleepTimer) => {
    sleepRef.current = value;
    setSleepState(value);
  }, []);

  const setSleep = useCallback(
    (mode: SleepMode) => applySleep(createSleepTimer(mode, Date.now())),
    [applySleep],
  );

  const setSpeed = useCallback((value: PlaybackSpeed) => {
    speedRef.current = value;
    setSpeedState(value);
    if (elementRef.current) applySpeed(elementRef.current, value);
    saveSpeed(window.localStorage, value);
  }, []);

  const applyRepeat = useCallback((value: RepeatConfig | null) => {
    repeatRef.current = value;
    setRepeat(value);
  }, []);

  const detach = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
  }, []);

  const stop = useCallback(() => {
    detach();
    elementRef.current?.pause();
    elementRef.current = null;
    setCurrentAyah(null);
    setState("idle");
    setFailed(false);
    applyRepeat(reduceRepeat(repeatRef.current, { type: "stop" }));
    applySleep(SLEEP_OFF);
  }, [detach, applyRepeat, applySleep]);

  const stopIfExpired = useCallback(() => {
    if (hasExpired(sleepRef.current, Date.now())) stop();
  }, [stop]);

  // The timeout can be late in a background tab or after the device slept, so
  // the deadline is also checked on return, during playback and between ayat.
  useEffect(() => {
    if (sleep.endsAt === null) return;
    const timeout = window.setTimeout(stop, Math.max(0, sleep.endsAt - Date.now()));
    document.addEventListener("visibilitychange", stopIfExpired);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", stopIfExpired);
    };
  }, [sleep, stop, stopIfExpired]);

  const play = useCallback(
    (ayahNumber: number) => {
      if (ayahNumber < 1 || ayahNumber > ayahCount) return;
      detach();
      elementRef.current?.pause();
      applyRepeat(reduceRepeat(repeatRef.current, { type: "play", ayah: ayahNumber }));

      const audio = new Audio(buildAyahAudioUrl(surahNumber, ayahNumber));
      applySpeed(audio, speedRef.current);
      elementRef.current = audio;
      setCurrentAyah(ayahNumber);
      setState("loading");
      setFailed(false);

      const onPlaying = () => setState("playing");
      const onError = () => {
        detach();
        setState("idle");
        setFailed(true);
      };
      const onEnded = () => {
        setState("idle");
        const transition = transitionAfterAyah(
          sleepRef.current,
          Date.now(),
          ayahNumber,
          repeatRef.current,
          useQuranStore.getState().audioAutoAdvance,
          ayahCount,
        );
        if (transition.action === "play") {
          if (repeatRef.current) {
            applyRepeat({ ...repeatRef.current, currentLoop: transition.nextLoop });
          }
          play(transition.ayah);
        } else {
          stop();
        }
      };
      const cleanup = () => {
        audio.removeEventListener("playing", onPlaying);
        audio.removeEventListener("error", onError);
        audio.removeEventListener("ended", onEnded);
        audio.removeEventListener("timeupdate", stopIfExpired);
      };
      audio.addEventListener("playing", onPlaying);
      audio.addEventListener("error", onError);
      audio.addEventListener("ended", onEnded);
      audio.addEventListener("timeupdate", stopIfExpired);
      cleanupRef.current = cleanup;

      void audio.play().catch(() => {
        // Superseded by a newer play()/stop(): don't clobber its state.
        if (elementRef.current !== audio) return;
        detach();
        setState("idle");
        setFailed(true);
      });
    },
    [surahNumber, ayahCount, detach, applyRepeat, stop, stopIfExpired],
  );

  const toggle = useCallback(
    (ayahNumber: number) => {
      if (currentAyah === ayahNumber && state !== "idle") {
        stop();
      } else {
        play(ayahNumber);
      }
    },
    [currentAyah, state, play, stop],
  );

  const startRepeat = useCallback(
    (startAyah: number, endAyah: number, loops: LoopCount) => {
      const config = createRepeat(startAyah, endAyah, loops, ayahCount);
      applyRepeat(config);
      play(config.startAyah);
    },
    [ayahCount, applyRepeat, play],
  );

  const endRepeat = useCallback(() => applyRepeat(null), [applyRepeat]);
  const tracksKhatam = useCallback(() => countsTowardKhatam(repeatRef.current), []);

  const next = useCallback(() => {
    if (currentAyah !== null && currentAyah < ayahCount) play(currentAyah + 1);
  }, [currentAyah, ayahCount, play]);

  const prev = useCallback(() => {
    if (currentAyah !== null && currentAyah > 1) play(currentAyah - 1);
  }, [currentAyah, play]);

  // Stops on unmount, and if the same player is handed another surah.
  useEffect(() => stop, [stop, surahNumber]);

  const stateFor = useCallback(
    (ayahNumber: number): AyahAudioState => (currentAyah === ayahNumber ? state : "idle"),
    [currentAyah, state],
  );

  return useMemo(
    () => ({
      currentAyah,
      state,
      failed,
      toggle,
      play,
      stop,
      next,
      prev,
      stateFor,
      repeat,
      startRepeat,
      endRepeat,
      tracksKhatam,
      speed,
      setSpeed,
      sleep,
      setSleep,
    }),
    [
      currentAyah,
      state,
      failed,
      toggle,
      play,
      stop,
      next,
      prev,
      stateFor,
      repeat,
      startRepeat,
      endRepeat,
      tracksKhatam,
      speed,
      setSpeed,
      sleep,
      setSleep,
    ],
  );
}
