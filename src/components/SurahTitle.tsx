import type { ReactNode } from "react";

import type { SurahMeta } from "../lib/types";

/** Reader heading with a trailing control (the mode toggle). */
export function SurahTitle({ surah, children }: { surah: SurahMeta; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0 flex-1">
        <h1 className="truncate font-display text-lg font-bold text-text">
          {surah.number}. {surah.englishName}
        </h1>
        <p className="truncate text-xs text-muted">
          {surah.numberOfAyahs} ayat · {surah.revelationType === "Meccan" ? "Makiyah" : "Madaniyah"}
          <span className="hidden sm:inline"> · {surah.englishNameTranslation}</span>
        </p>
      </div>
      <span
        dir="rtl"
        lang="ar"
        className="hidden shrink-0 font-arabic text-2xl text-primary sm:block"
      >
        {surah.name}
      </span>
      {children}
    </div>
  );
}
