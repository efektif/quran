/*
 * Playback speed and Sleep Timer. Pure helpers; the player lives in audio.ts.
 * The speed is a device preference in its own localStorage key, outside the
 * synced store. The timer is session-only. Neither is ever sent anywhere.
 */

import { nextAyahOnEnded, type EndedTransition, type RepeatConfig } from "./audioRepeat";

export const PLAYBACK_SPEEDS = [0.75, 1, 1.25] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

export const SPEED_STORAGE_KEY = "quran-playback-speed";

export function loadSpeed(storage: Pick<Storage, "getItem"> | undefined): PlaybackSpeed {
  try {
    const saved = Number(storage?.getItem(SPEED_STORAGE_KEY));
    return PLAYBACK_SPEEDS.find((speed) => speed === saved) ?? 1;
  } catch {
    // Blocked storage: play at normal speed.
    return 1;
  }
}

export function saveSpeed(
  storage: Pick<Storage, "setItem"> | undefined,
  speed: PlaybackSpeed,
): void {
  try {
    storage?.setItem(SPEED_STORAGE_KEY, String(speed));
  } catch {
    // Blocked or full storage: the choice lasts for this page only.
  }
}

export const SLEEP_MODES = ["off", "15m", "30m", "60m", "end-of-ayah"] as const;
export type SleepMode = (typeof SLEEP_MODES)[number];

export interface SleepTimer {
  mode: SleepMode;
  /** Wall-clock deadline, so a throttled background tab cannot drift. */
  endsAt: number | null;
}

export const SLEEP_OFF: SleepTimer = { mode: "off", endsAt: null };

const MINUTES: Partial<Record<SleepMode, number>> = { "15m": 15, "30m": 30, "60m": 60 };

export function createSleepTimer(mode: SleepMode, now: number): SleepTimer {
  const minutes = MINUTES[mode];
  return { mode, endsAt: minutes ? now + minutes * 60_000 : null };
}

export const remainingMs = ({ endsAt }: SleepTimer, now: number): number =>
  endsAt === null ? 0 : Math.max(0, endsAt - now);

export const hasExpired = ({ endsAt }: SleepTimer, now: number): boolean =>
  endsAt !== null && now >= endsAt;

/** `m:ss`, rounded up so it reads 0:00 only once the time is over. */
export function formatRemaining(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** What follows a finished ayah. The Sleep Timer outranks Murajaah and auto-advance. */
export function transitionAfterAyah(
  timer: SleepTimer,
  now: number,
  currentAyah: number,
  repeat: RepeatConfig | null,
  autoPlayNext: boolean,
  totalAyahs: number,
): EndedTransition {
  if (timer.mode === "end-of-ayah" || hasExpired(timer, now)) return { action: "stop" };
  return nextAyahOnEnded(currentAyah, repeat, autoPlayNext, totalAyahs);
}
