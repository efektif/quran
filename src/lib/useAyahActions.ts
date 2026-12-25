"use client";

import { useEffect, useState } from "react";

import { resolveTranslation } from "./ayahDisplay";
import { shareAyah } from "./share";
import { useQuranStore } from "./store";
import type { Ayah, Surah } from "./types";

/** Selected translations, bookmark state and copy/share for one ayah. */
export function useAyahActions(surah: Surah, ayah: Ayah) {
  const idTranslation = useQuranStore((state) => state.idTranslation);
  const enTranslation = useQuranStore((state) => state.enTranslation);
  const bookmarked = useQuranStore((state) =>
    state.bookmarks.some((b) => b.surah === surah.number && b.ayah === ayah.numberInSurah),
  );
  const toggle = useQuranStore((state) => state.toggleBookmark);
  // Remember which ayah was copied: the Scroll toolbar is reused across ayat.
  const [copiedAyah, setCopiedAyah] = useState<number | null>(null);

  useEffect(() => {
    if (copiedAyah === null) return;
    const timer = setTimeout(() => setCopiedAyah(null), 1500);
    return () => clearTimeout(timer);
  }, [copiedAyah]);

  const idText = idTranslation ? resolveTranslation(ayah, idTranslation) : null;
  const enText = enTranslation ? resolveTranslation(ayah, enTranslation) : null;

  return {
    idTranslation,
    enTranslation,
    idText,
    enText,
    bookmarked,
    copied: copiedAyah === ayah.numberInSurah,
    toggleBookmark: () => toggle(surah.number, ayah.numberInSurah),
    copy: async () => {
      // Web Share on mobile, clipboard (text + citation + link) otherwise.
      const outcome = await shareAyah(surah, ayah, [idText, enText]);
      if (outcome === "copied") setCopiedAyah(ayah.numberInSurah);
    },
  };
}
