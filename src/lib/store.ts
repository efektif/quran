"use client";

import { create, type StateCreator } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { markAyahRead, startNextKhatam, type Khatams } from "./khatam";
import { advanceByReading, dayKey, type KhatamPlan } from "./khatamPlanner";
import { cleanNote, MAX_TAGS_PER_AYAH, normalizeTags, type AyahTags, type Notes } from "./notes";
import { safeLocalStorage, sanitizePersistedState } from "./persistedState";

export type Theme = "dark" | "light";
export type ReadingMode = "pager" | "mushaf";

export interface Bookmark {
  surah: number;
  ayah: number;
  createdAt: number;
}

export interface LastViewed {
  surahNumber: number;
  ayahNumber: number;
  timestamp: number;
}

export interface HiddenTranslations {
  id: string | null;
  en: string | null;
}

export interface SholatLocation {
  label: string;
  latitude: number;
  longitude: number;
  /** IANA timezone of the location, e.g. Asia/Jakarta. */
  timezone: string;
}

export interface QuranState {
  theme: Theme;
  setTheme: (theme: Theme) => void;

  /** Active Indonesian translation identifier; null hides it. */
  idTranslation: string | null;
  setIdTranslation: (id: string | null) => void;

  /** Active English translation identifier; null hides it. */
  enTranslation: string | null;
  setEnTranslation: (id: string | null) => void;

  /** What toggleTranslations last hid, so showing them again restores the choice. */
  hiddenTranslations: HiddenTranslations | null;
  /** Hide every translation, or bring back the ones hidden last. */
  toggleTranslations: () => void;

  readingMode: ReadingMode;
  setReadingMode: (mode: ReadingMode) => void;

  bookmarks: Bookmark[];
  toggleBookmark: (surah: number, ayah: number) => void;

  /** Personal plain-text notes by "surah:ayah"; they outlive the bookmark. */
  notes: Notes;
  /** Empty text deletes the note. */
  setNote: (surah: number, ayah: number, text: string) => void;
  /** Collections a saved ayah belongs to, by "surah:ayah". */
  tags: AyahTags;
  setTags: (surah: number, ayah: number, tags: string[]) => void;

  lastViewed: LastViewed | null;
  setLastViewed: (surahNumber: number, ayahNumber: number) => void;

  /** Date-keyed (YYYY-MM-DD) sets of "surah:ayah" read, for weekly stats. */
  readingLog: Record<string, string[]>;
  logAyahRead: (surahNumber: number, ayahNumber: number, dayKey: string) => void;

  /** Ayat read per khatam; unlike `lastViewed` it never goes backwards. */
  khatams: Khatams;
  startKhatam: () => void;

  /** Reading target in mushaf pages; see khatamPlanner.ts. */
  khatamPlan: KhatamPlan | null;
  setKhatamPlan: (plan: KhatamPlan | null) => void;
  /** Count plan pages while reading. Off until the reader asks for it. */
  khatamAutoAdvance: boolean;
  setKhatamAutoAdvance: (value: boolean) => void;
  trackKhatamPlan: (
    from: { surah: number; ayah: number },
    to: { surah: number; ayah: number },
    today: string,
  ) => void;

  alKahfDismissedDay: string | null;
  dismissAlKahf: (dayKey: string) => void;

  location: SholatLocation | null;
  setLocation: (location: SholatLocation) => void;

  /** Calculation method id from @masaajid/prayer-times (default Kemenag). */
  sholatMethod: string;
  setSholatMethod: (method: string) => void;

  audioAutoAdvance: boolean;
  setAudioAutoAdvance: (value: boolean) => void;

  /** Single-key shortcuts ("/", J, K); can be turned off (WCAG 2.1.4). */
  keyboardShortcuts: boolean;
  setKeyboardShortcuts: (value: boolean) => void;
}

const DEFAULT_ID_TRANSLATION = "id.indonesian";

export const STORE_STORAGE_KEY = "quran-store";

export const createQuranState: StateCreator<QuranState> = (set, get) => ({
  // Classic mushaf look: light paper is the default profile.
  theme: "light",
  setTheme: (theme) => set({ theme }),

  idTranslation: DEFAULT_ID_TRANSLATION,
  setIdTranslation: (idTranslation) => set({ idTranslation }),

  enTranslation: null,
  setEnTranslation: (enTranslation) => set({ enTranslation }),

  hiddenTranslations: null,
  toggleTranslations: () => {
    const { idTranslation: id, enTranslation: en, hiddenTranslations } = get();
    if (id !== null || en !== null) {
      set({ idTranslation: null, enTranslation: null, hiddenTranslations: { id, en } });
      return;
    }
    const restored = hiddenTranslations ?? { id: DEFAULT_ID_TRANSLATION, en: null };
    set({
      idTranslation: restored.id,
      enTranslation: restored.en,
      hiddenTranslations: null,
    });
  },

  readingMode: "mushaf",
  setReadingMode: (readingMode) => set({ readingMode }),

  bookmarks: [],
  toggleBookmark: (surah, ayah) => {
    const existing = get().bookmarks;
    const found = existing.some((b) => b.surah === surah && b.ayah === ayah);
    set({
      bookmarks: found
        ? existing.filter((b) => !(b.surah === surah && b.ayah === ayah))
        : [...existing, { surah, ayah, createdAt: Date.now() }],
    });
  },

  notes: {},
  setNote: (surah, ayah, text) => {
    const key = `${surah}:${ayah}`;
    const { [key]: previous, ...others } = get().notes;
    const clean = cleanNote(text);
    if (clean === (previous?.text ?? "")) return;
    const updatedAt = Math.max(Date.now(), (previous?.updatedAt ?? 0) + 1);
    set({ notes: clean === "" ? others : { ...others, [key]: { text: clean, updatedAt } } });
  },

  tags: {},
  setTags: (surah, ayah, tags) => {
    const key = `${surah}:${ayah}`;
    const { [key]: previous = [], ...others } = get().tags;
    const next = normalizeTags(tags).slice(0, Math.max(MAX_TAGS_PER_AYAH, previous.length));
    if (next.join("\n") === previous.join("\n")) return;
    set({ tags: next.length === 0 ? others : { ...others, [key]: next } });
  },

  lastViewed: null,
  setLastViewed: (surahNumber, ayahNumber) => {
    // Always later than the position it replaces, which may come from a synced
    // device whose clock is ahead of this one.
    const timestamp = Math.max(Date.now(), (get().lastViewed?.timestamp ?? 0) + 1);
    set({ lastViewed: { surahNumber, ayahNumber, timestamp } });
  },

  readingLog: {},
  logAyahRead: (surahNumber, ayahNumber, dayKey) => {
    const khatams = markAyahRead(get().khatams, { surah: surahNumber, ayah: ayahNumber });
    if (khatams !== get().khatams) set({ khatams });

    const key = `${surahNumber}:${ayahNumber}`;
    const log = get().readingLog;
    const day = log[dayKey] ?? [];
    if (day.includes(key)) return;
    // Keep at most the last 14 days to bound storage growth.
    const entries = Object.entries(log)
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 13);
    set({
      readingLog: {
        ...Object.fromEntries(entries),
        [dayKey]: [...day, key],
      },
    });
  },

  khatams: {},
  startKhatam: () => set({ khatams: startNextKhatam(get().khatams) }),

  khatamPlan: null,
  setKhatamPlan: (khatamPlan) => set({ khatamPlan }),
  khatamAutoAdvance: false,
  setKhatamAutoAdvance: (khatamAutoAdvance) => set({ khatamAutoAdvance }),
  trackKhatamPlan: (from, to, today) => {
    const { khatamPlan, khatamAutoAdvance } = get();
    if (!khatamAutoAdvance || khatamPlan === null) return;
    const next = advanceByReading(khatamPlan, from, to, today);
    if (next !== khatamPlan) set({ khatamPlan: next });
  },

  alKahfDismissedDay: null,
  dismissAlKahf: (dayKey) => set({ alKahfDismissedDay: dayKey }),

  location: null,
  setLocation: (location) => set({ location }),

  sholatMethod: "Kemenag",
  setSholatMethod: (sholatMethod) => set({ sholatMethod }),

  audioAutoAdvance: true,
  setAudioAutoAdvance: (audioAutoAdvance) => set({ audioAutoAdvance }),

  keyboardShortcuts: true,
  setKeyboardShortcuts: (keyboardShortcuts) => set({ keyboardShortcuts }),
});

export const useQuranStore = create<QuranState>()(
  persist(createQuranState, {
    name: STORE_STORAGE_KEY,
    // Static export: markup is pre-rendered, so localStorage must not be
    // read during SSR. Components gate on useHasHydrated() below.
    skipHydration: true,
    storage: createJSONStorage(() => safeLocalStorage),
    // localStorage is user-editable and may predate the current shape: only
    // values that validate override the defaults.
    merge: (persisted, current) => ({ ...current, ...sanitizePersistedState(persisted) }),
  }),
);

/**
 * The ayah on screen in this tab. Apart from `lastViewed`, which other tabs and
 * synced devices can move while someone is reading here.
 */
export const useReaderPositionStore = create<{ surah: number; ayah: number } | null>(() => null);

export function recordReaderPosition(surah: number, ayah: number, tracksKhatam: boolean): void {
  const previous = useReaderPositionStore.getState();
  const position = { surah, ayah };
  const today = dayKey();
  useReaderPositionStore.setState(position, true);

  const { trackKhatamPlan, setLastViewed, logAyahRead } = useQuranStore.getState();
  // Murajaah moves the feed back and forth without advancing the plan.
  if (previous && tracksKhatam) trackKhatamPlan(previous, position, today);
  setLastViewed(surah, ayah);
  logAyahRead(surah, ayah, today);
}

/** Set once localStorage rehydration finishes; gates store-dependent UI. */
export const useHydrationStore = create<{ hydrated: boolean }>(() => ({ hydrated: false }));

export function useHasHydrated(): boolean {
  return useHydrationStore((state) => state.hydrated);
}

export async function rehydrateStore(): Promise<void> {
  try {
    await useQuranStore.persist.rehydrate();
  } finally {
    useHydrationStore.setState({ hydrated: true });
  }
}
