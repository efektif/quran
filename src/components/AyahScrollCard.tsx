"use client";

import { memo } from "react";

import { resolveTranslation, toArabicIndic } from "../lib/ayahDisplay";
import { useQuranStore } from "../lib/store";
import type { Ayah } from "../lib/types";

/**
 * Full-height ayah for the Scroll feed: text only. Actions live in the shared
 * AyahToolbar below the feed, so they stay reachable on ayat longer than the
 * screen. Memoized because the feed re-renders on every ayah change.
 */
export const AyahScrollCard = memo(function AyahScrollCard({ ayah }: { ayah: Ayah }) {
  const idTranslation = useQuranStore((state) => state.idTranslation);
  const enTranslation = useQuranStore((state) => state.enTranslation);

  const idText = idTranslation ? resolveTranslation(ayah, idTranslation) : null;
  const enText = enTranslation ? resolveTranslation(ayah, enTranslation) : null;
  const footnotes = idTranslation === "id.indonesian" ? ayah.translationFootnotes : undefined;

  return (
    <div className="flex flex-1 flex-col justify-center py-8">
      <p
        dir="rtl"
        lang="ar"
        className="font-arabic text-right text-3xl leading-[2.2] text-arabic sm:text-4xl sm:leading-[2.2]"
      >
        {ayah.text}
        <span
          className="mx-2 inline-flex h-9 w-9 items-center justify-center rounded-full border-[3px] border-double border-gold align-middle text-sm text-gold-text"
          dir="ltr"
        >
          {toArabicIndic(ayah.numberInSurah)}
        </span>
      </p>

      {idText || enText ? (
        <div className="mt-6 border-t-[3px] border-double border-border pt-4">
          {idText ? <p className="text-base leading-7 text-text">{idText}</p> : null}
          {idText && footnotes ? (
            <p className="mt-2 border-l-2 border-gold/50 pl-3 text-xs leading-5 text-muted">
              {footnotes}
            </p>
          ) : null}
          {enText ? (
            <p lang="en" className={`text-sm leading-6 text-muted italic ${idText ? "mt-3" : ""}`}>
              {enText}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});
