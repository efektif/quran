/*
 * Mode Murajaah: loop an ayah range. Pure state only; the player lives in
 * audio.ts. Session-only, never persisted or synced.
 */

export type LoopCount = number | "infinite";

export interface RepeatConfig {
  startAyah: number;
  endAyah: number;
  targetLoops: LoopCount;
  /** 1-based pass through the range. */
  currentLoop: number;
}

export const LOOP_CHOICES: readonly LoopCount[] = [2, 3, 5, "infinite"];

export type EndedTransition =
  | { action: "play"; ayah: number; nextLoop: number }
  | { action: "stop" };

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(Math.trunc(value) || min, min), max);

/** A range inside the surah, in order, starting at the first pass. */
export function createRepeat(
  startAyah: number,
  endAyah: number,
  targetLoops: LoopCount,
  totalAyahs: number,
): RepeatConfig {
  const a = clamp(startAyah, 1, totalAyahs);
  const b = clamp(endAyah, 1, totalAyahs);
  return {
    startAyah: Math.min(a, b),
    endAyah: Math.max(a, b),
    targetLoops:
      targetLoops === "infinite" ? targetLoops : clamp(targetLoops, 1, Number.MAX_SAFE_INTEGER),
    currentLoop: 1,
  };
}

/**
 * What plays after `currentAyah` finishes. A repeat range takes precedence over
 * auto-advance, so the reader's saved preference is never touched.
 */
export function nextAyahOnEnded(
  currentAyah: number,
  repeat: RepeatConfig | null,
  autoPlayNext: boolean,
  totalAyahs: number,
): EndedTransition {
  if (repeat === null) {
    return autoPlayNext && currentAyah < totalAyahs
      ? { action: "play", ayah: currentAyah + 1, nextLoop: 1 }
      : { action: "stop" };
  }
  const { startAyah, endAyah, targetLoops, currentLoop } = repeat;
  if (currentAyah < endAyah) {
    return { action: "play", ayah: currentAyah + 1, nextLoop: currentLoop };
  }
  if (targetLoops === "infinite" || currentLoop < targetLoops) {
    return { action: "play", ayah: startAyah, nextLoop: currentLoop + 1 };
  }
  return { action: "stop" };
}

export type RepeatEvent = { type: "play"; ayah: number } | { type: "stop" } | { type: "surah" };

/**
 * Stopping or changing surah ends the repeat. So does playing an ayah outside
 * the range; inside it (including a retry) the pass count is kept.
 */
export function reduceRepeat(repeat: RepeatConfig | null, event: RepeatEvent): RepeatConfig | null {
  if (repeat === null || event.type !== "play") return null;
  return event.ayah >= repeat.startAyah && event.ayah <= repeat.endAyah ? repeat : null;
}

/** Repeated listening is memorising, not reading on: the planner ignores it. */
export const countsTowardKhatam = (repeat: RepeatConfig | null): boolean => repeat === null;

export function repeatCaption({
  startAyah,
  endAyah,
  targetLoops,
  currentLoop,
}: RepeatConfig): string {
  const range = startAyah === endAyah ? `${startAyah}` : `${startAyah}–${endAyah}`;
  return `Ayat ${range} · ${currentLoop}/${targetLoops === "infinite" ? "∞" : targetLoops}`;
}
