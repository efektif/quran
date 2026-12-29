import { SyncError } from "../errors.ts";
import { arrayOf, canonicalJson, detach, nullable, own, recordOf, shape, type Guard } from "../json.ts";
import { compareHlc, isHlc, type Hlc } from "./hlc.ts";

/** Ayah count of surah 1..114 (Hafs, Kufan count). */
const AYAH_COUNTS: readonly number[] = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135, 112, 78, 118, 64, 77,
  227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89, 59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55,
  78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30, 52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36,
  25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
];
export const TOTAL_AYAHS = 6236;

export type AyahPosition = { readonly surah: number; readonly ayah: number };
/** Inclusive range of global ayah numbers (1..6236). */
export type AyahRange = readonly [start: number, end: number];

/** 1:1 → 1, 114:6 → 6236. */
export function ayahToNumber({ surah, ayah }: AyahPosition): number {
  const count = AYAH_COUNTS[surah - 1];
  if (count === undefined || !Number.isInteger(ayah) || ayah < 1 || ayah > count) {
    throw new SyncError("invalid_input", "No such ayah.");
  }
  return AYAH_COUNTS.slice(0, surah - 1).reduce((sum, value) => sum + value, 0) + ayah;
}

export function numberToAyah(number: number): AyahPosition {
  if (!isAyahNumber(number)) throw new SyncError("invalid_input", "No such ayah.");
  let ayah = number;
  let surah = 1;
  for (const count of AYAH_COUNTS) {
    if (ayah <= count) break;
    ayah -= count;
    surah += 1;
  }
  return { surah, ayah };
}

const isAyahNumber: Guard<number> = (value): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= TOTAL_AYAHS;
const isRange: Guard<AyahRange> = (value): value is AyahRange =>
  Array.isArray(value) &&
  value.length === 2 &&
  isAyahNumber(value[0]) &&
  isAyahNumber(value[1]) &&
  value[0] <= value[1];

type LastRead = { readonly ayah: number; readonly hlc: Hlc };

/**
 * Two cursors that must not overwrite each other: `lastRead` is where the
 * reader chose to be (latest wins, may go backwards), `khatams` is what was
 * actually read per cycle (only ever grows).
 */
export type QuranState = {
  readonly lastRead: LastRead | null;
  /** Khatam cycle number → ranges read, sorted and non-adjacent. */
  readonly khatams: Readonly<Record<string, readonly AyahRange[]>>;
};

const isCycle = (value: string) => /^[1-9]\d{0,8}$/.test(value);

export const isQuranState: Guard<QuranState> = (value): value is QuranState =>
  shape<QuranState>({
    lastRead: nullable(shape<LastRead>({ ayah: isAyahNumber, hlc: isHlc })),
    khatams: recordOf(arrayOf(isRange)),
  })(value) && Object.keys(value.khatams).every(isCycle);

export const emptyQuran = (): QuranState => ({ lastRead: null, khatams: {} });

export const setLastRead = (state: QuranState, position: AyahPosition, hlc: Hlc): QuranState =>
  mergeQuran(state, { lastRead: { ayah: ayahToNumber(position), hlc }, khatams: {} });

export function markAyahsRead(
  state: QuranState,
  khatam: number,
  from: AyahPosition,
  to: AyahPosition,
): QuranState {
  const range: AyahRange = [ayahToNumber(from), ayahToNumber(to)];
  if (range[0] > range[1]) throw new SyncError("invalid_input", "The range ends before it starts.");
  return mergeQuran(state, { lastRead: null, khatams: { [cycleKey(khatam)]: [range] } });
}

export const startKhatam = (state: QuranState, khatam: number): QuranState =>
  mergeQuran(state, { lastRead: null, khatams: { [cycleKey(khatam)]: [] } });

function cycleKey(khatam: number): string {
  if (!isCycle(String(khatam))) throw new SyncError("invalid_input", "Invalid khatam number.");
  return String(khatam);
}

export function mergeQuran(a: QuranState, b: QuranState): QuranState {
  const cycles = Object.entries(b.khatams).map(
    ([cycle, ranges]) => [cycle, unionRanges(own(a.khatams, cycle) ?? [], ranges)] as const,
  );
  return {
    lastRead: latestRead(a.lastRead, b.lastRead),
    khatams: { ...a.khatams, ...Object.fromEntries(cycles) },
  };
}

function latestRead(a: LastRead | null, b: LastRead | null): LastRead | null {
  if (a === null || b === null) return a ?? b;
  const order = compareHlc(a.hlc, b.hlc) || (canonicalJson(a) >= canonicalJson(b) ? 1 : -1);
  return order > 0 ? a : b;
}

/** Interval-set union; touching ranges are joined. */
export function unionRanges(a: readonly AyahRange[], b: readonly AyahRange[]): AyahRange[] {
  const merged: [number, number][] = [];
  for (const [start, end] of [...a, ...b].sort((x, y) => x[0] - y[0])) {
    const last = merged.at(-1);
    if (last !== undefined && start <= last[1] + 1) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

export type KhatamView = {
  readonly khatam: number;
  readonly ranges: readonly AyahRange[];
  readonly furthestProgress: AyahPosition | null;
  readonly ayahsRead: number;
  readonly complete: boolean;
};

export type QuranView = {
  readonly lastRead: (AyahPosition & { readonly at: number }) | null;
  /** Highest started cycle; 1 before anything was read. */
  readonly currentKhatam: number;
  readonly khatams: readonly KhatamView[];
};

export function currentKhatam(state: QuranState): number {
  return Object.keys(state.khatams).reduce((max, cycle) => Math.max(max, Number(cycle)), 1);
}

export function readQuran(state: QuranState): QuranView {
  const { lastRead } = state;
  return {
    lastRead: lastRead && { ...numberToAyah(lastRead.ayah), at: lastRead.hlc.wall },
    currentKhatam: currentKhatam(state),
    khatams: Object.entries(state.khatams)
      .map(([cycle, ranges]) => {
        const furthest = ranges.at(-1)?.[1];
        const ayahsRead = ranges.reduce((sum, [start, end]) => sum + end - start + 1, 0);
        return {
          khatam: Number(cycle),
          ranges: detach(ranges),
          furthestProgress: furthest === undefined ? null : numberToAyah(furthest),
          ayahsRead,
          complete: ayahsRead === TOTAL_AYAHS,
        };
      })
      .sort((a, b) => a.khatam - b.khatam),
  };
}
