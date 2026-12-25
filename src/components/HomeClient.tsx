"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { useHasHydrated, useQuranStore } from "../lib/store";
import { Tabs } from "./Tabs";
import type { JuzStart, SurahMeta } from "../lib/types";

interface HomeClientProps {
  surahs: SurahMeta[];
  juzMap: JuzStart[];
}

const LIST_TABS = [
  { value: "surah", label: "Surah" },
  { value: "juz", label: "Juz" },
] as const;

export function HomeClient({ surahs, juzMap }: HomeClientProps) {
  const [tab, setTab] = useState<"surah" | "juz">("surah");
  const hydrated = useHasHydrated();
  const lastViewed = useQuranStore((state) => state.lastViewed);
  const bookmarks = useQuranStore((state) => state.bookmarks);
  const readingLog = useQuranStore((state) => state.readingLog);

  const lastViewedSurah = useMemo(
    () => (lastViewed ? surahs.find((s) => s.number === lastViewed.surahNumber) : null),
    [lastViewed, surahs],
  );

  const [weekAyahCount, setWeekAyahCount] = useState(0);

  // Locale-formatted date key is client-only: computing it during render
  // would mix the server's locale/timezone with the browser's. Compute it
  // post-hydration instead (the count is only rendered once hydrated).
  useEffect(() => {
    if (!hydrated) return;
    const since = new Date();
    since.setDate(since.getDate() - 6);
    const sinceKey = since.toLocaleDateString("en-CA");
    setWeekAyahCount(
      Object.entries(readingLog)
        .filter(([day]) => day >= sinceKey)
        .reduce((total, [, ayahs]) => total + ayahs.length, 0),
    );
  }, [hydrated, readingLog]);

  const bookmarkedSurahs = useMemo(() => new Set(bookmarks.map((b) => b.surah)), [bookmarks]);

  return (
    <div className="py-5">
      <div className="resume-slot mb-4">
        {hydrated && lastViewed && lastViewedSurah ? (
          <Link
            href={`/surah/${lastViewed.surahNumber}/?ayat=${lastViewed.ayahNumber}`}
            aria-label={`Lanjutkan membaca ${lastViewedSurah.englishName} ayat ${lastViewed.ayahNumber}`}
            className="motion-fade flex min-h-[5.75rem] items-center gap-4 rounded-sm border-[3px] border-double border-gold/70 bg-primary-soft px-4 py-3 hover:border-gold"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-primary">Lanjutkan membaca</span>
              <span className="block truncate font-display text-base font-bold text-text">
                {lastViewedSurah.englishName}, ayat {lastViewed.ayahNumber}
              </span>
              {weekAyahCount > 0 ? (
                <span className="block text-xs text-muted">
                  {weekAyahCount} ayat dibaca dalam 7 hari
                </span>
              ) : null}
            </span>
            <span lang="ar" dir="rtl" className="shrink-0 font-arabic text-xl text-arabic">
              {lastViewedSurah.name}
            </span>
          </Link>
        ) : null}
      </div>

      <Tabs
        id="daftar"
        label="Navigasi daftar"
        options={LIST_TABS}
        value={tab}
        onChange={setTab}
        className="rounded-t-sm border-b-0"
      />

      <div role="tabpanel" id="daftar-panel" aria-labelledby={`daftar-tab-${tab}`}>
        {tab === "surah" ? (
          <ul className="divide-y divide-border rounded-b-sm border border-border bg-base">
            {surahs.map((surah) => (
              <li key={surah.number}>
                <Link
                  href={`/surah/${surah.number}/`}
                  aria-label={`Buka surah ${surah.englishName}`}
                  className="motion-fade flex items-center gap-3 px-4 py-3 hover:bg-surface"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center border-[3px] border-double border-gold/70 font-display text-sm font-bold text-gold-text">
                    {surah.number}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 font-display text-base font-bold text-text">
                      <span className="truncate">{surah.englishName}</span>
                      {hydrated && bookmarkedSurahs.has(surah.number) ? (
                        <span
                          className="inline-block h-2 w-2 shrink-0 rounded-full bg-primary"
                          role="img"
                          title="Ada ayat tersimpan"
                          aria-label="Ada ayat tersimpan"
                        />
                      ) : null}
                    </span>
                    <span className="block text-xs text-muted">
                      {surah.numberOfAyahs} ayat ·{" "}
                      {surah.revelationType === "Meccan" ? "Makiyah" : "Madaniyah"}
                      <span className="hidden sm:inline"> · {surah.englishNameTranslation}</span>
                    </span>
                  </span>
                  <span className="font-arabic shrink-0 text-xl text-primary">{surah.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="grid grid-cols-2 gap-px rounded-b-sm border border-border bg-border sm:grid-cols-3">
            {juzMap.map((juz) => (
              <li key={juz.juz} className="bg-base">
                <Link
                  href={`/juz/${juz.juz}/`}
                  aria-label={`Buka juz ${juz.juz}, mulai dari ${juz.surahEnglishName} ayat ${juz.ayahNumber}`}
                  className="motion-fade block px-4 py-3 hover:bg-surface"
                >
                  <span className="block font-display text-base font-bold text-primary">
                    Juz {juz.juz}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted">
                    {juz.surahEnglishName} {juz.ayahNumber}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
