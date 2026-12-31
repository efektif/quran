import {
  ayahToNumber,
  currentKhatam,
  isQuranState,
  readQuran,
  startKhatam,
  unionRanges,
  type AyahPosition,
  type AyahRange,
  type KhatamView,
} from "../../vendor/@efektif/sync/conflict/quran";

/**
 * Ayat read per khatam cycle, as sorted ranges of global ayah numbers. Only
 * ever grows: going back to an earlier ayah moves `lastViewed`, never this.
 */
export type Khatams = Readonly<Record<string, readonly AyahRange[]>>;

export const isKhatams = (value: unknown): value is Khatams =>
  isQuranState({ lastRead: null, khatams: value });

/** Null for a position the mushaf does not have. */
export function ayahNumberOrNull(position: AyahPosition): number | null {
  try {
    return ayahToNumber(position);
  } catch {
    return null;
  }
}

/** Same object when the ayah already counts, so subscribers are not woken up. */
export function markAyahRead(khatams: Khatams, position: AyahPosition): Khatams {
  const ayah = ayahNumberOrNull(position);
  if (ayah === null) return khatams;
  const cycle = currentKhatam({ lastRead: null, khatams });
  const ranges = khatams[cycle] ?? [];
  if (coversRange(ranges, [ayah, ayah])) return khatams;
  return { ...khatams, [cycle]: unionRanges(ranges, [[ayah, ayah]]) };
}

export function startNextKhatam(khatams: Khatams): Khatams {
  const state = { lastRead: null, khatams };
  return startKhatam(state, currentKhatam(state) + 1).khatams;
}

export const coversRange = (ranges: readonly AyahRange[], [start, end]: AyahRange): boolean =>
  ranges.some(([from, to]) => from <= start && end <= to);

/** Union the ayat read in each cycle, including cycles just started. */
export function mergeKhatams(a: Khatams, b: Khatams): Khatams {
  const cycles = new Set([...Object.keys(a), ...Object.keys(b)]);
  return Object.fromEntries(
    [...cycles].map((cycle) => [cycle, unionRanges(a[cycle] ?? [], b[cycle] ?? [])]),
  );
}

/** The cycle being read now; null before anything was read. */
export function currentKhatamView(khatams: Khatams): KhatamView | null {
  return readQuran({ lastRead: null, khatams }).khatams.at(-1) ?? null;
}
