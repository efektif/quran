"use client";

import { useState } from "react";

import type { AyahAudioState } from "../lib/audio";
import { TAFSIR_BASE_URL } from "../lib/constants";
import { shareAyah } from "../lib/share";
import { useQuranStore } from "../lib/store";
import type { Ayah, Surah } from "../lib/types";
import { TRANSLATION_SOURCES } from "../data/translation-sources";

interface AyahCardProps {
  surah: Surah;
  ayah: Ayah;
  audioState: AyahAudioState;
  onPlayAudio: () => void;
}

function resolveTranslation(ayah: Ayah, identifier: string): string {
  if (identifier === "id.indonesian") return ayah.translationId;
  if (identifier === "en.sahih") return ayah.translationEn;
  return ayah.translations?.[identifier] ?? "";
}

function translationLabel(identifier: string): string {
  return TRANSLATION_SOURCES.find((s) => s.identifier === identifier)?.label ?? identifier;
}

export function AyahCard({ surah, ayah, audioState, onPlayAudio }: AyahCardProps) {
  const idTranslation = useQuranStore((state) => state.idTranslation);
  const enTranslation = useQuranStore((state) => state.enTranslation);
  const bookmarks = useQuranStore((state) => state.bookmarks);
  const toggleBookmark = useQuranStore((state) => state.toggleBookmark);
  const [copied, setCopied] = useState(false);

  const bookmarked = bookmarks.some(
    (b) => b.surah === surah.number && b.ayah === ayah.numberInSurah,
  );

  const idText = idTranslation ? resolveTranslation(ayah, idTranslation) : null;
  const enText = enTranslation ? resolveTranslation(ayah, enTranslation) : null;

  const handleCopy = async () => {
    // Web Share on mobile, clipboard (text + citation + link) otherwise.
    const outcome = await shareAyah(surah, ayah, [idText, enText]);
    if (outcome === "copied") {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <article className="rounded-sm border border-border bg-base p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-border pb-3">
        <span className="font-display text-sm font-bold text-text">
          {surah.englishName} {surah.number}:{ayah.numberInSurah}
        </span>
        <span className="text-xs text-muted">
          Juz {ayah.juz} · Hal. {ayah.page}
        </span>
      </div>

      <p
        dir="rtl"
        lang="ar"
        className="font-arabic text-right text-3xl leading-[2.2] text-arabic sm:text-4xl sm:leading-[2.2]"
      >
        {ayah.text}
        <span
          className="mx-2 inline-flex h-9 w-9 items-center justify-center rounded-full border-[3px] border-double border-gold align-middle text-sm text-gold"
          dir="ltr"
        >
          {toArabicIndic(ayah.numberInSurah)}
        </span>
      </p>

      <TranslationBlocks
        idText={idText}
        idTranslation={idTranslation}
        enText={enText}
        enTranslation={enTranslation}
        footnotes={idTranslation === "id.indonesian" ? ayah.translationFootnotes : undefined}
      />

      <AyahActions
        surah={surah}
        ayah={ayah}
        audioState={audioState}
        bookmarked={bookmarked}
        copied={copied}
        onPlayAudio={onPlayAudio}
        onToggleBookmark={() => toggleBookmark(surah.number, ayah.numberInSurah)}
        onCopy={handleCopy}
      />
    </article>
  );
}

function TranslationBlocks({
  idText,
  idTranslation,
  enText,
  enTranslation,
  footnotes,
}: {
  idText: string | null;
  idTranslation: string | null;
  enText: string | null;
  enTranslation: string | null;
  footnotes?: string;
}) {
  return (
    <div className="mt-5 border-t-[3px] border-double border-border pt-4">
      {idText ? (
        <div className={enText ? "mb-4" : undefined}>
          <p className="label-caps mb-1.5">{translationLabel(idTranslation!)}</p>
          <p className="text-base leading-7 text-text">{idText}</p>
          {footnotes ? (
            <p className="mt-2 border-l-2 border-gold/50 pl-3 text-xs leading-5 text-muted">
              {footnotes}
            </p>
          ) : null}
        </div>
      ) : null}

      {enText ? (
        <div>
          <p className="label-caps mb-1.5">{translationLabel(enTranslation!)}</p>
          <p className="text-base leading-7 text-text italic">{enText}</p>
        </div>
      ) : null}
    </div>
  );
}

function AyahActions({
  surah,
  ayah,
  audioState,
  bookmarked,
  copied,
  onPlayAudio,
  onToggleBookmark,
  onCopy,
}: {
  surah: Surah;
  ayah: Ayah;
  audioState: AyahAudioState;
  bookmarked: boolean;
  copied: boolean;
  onPlayAudio: () => void;
  onToggleBookmark: () => void;
  onCopy: () => void;
}) {
  return (
    <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
      <ActionButton
        onClick={onPlayAudio}
        active={audioState !== "idle"}
        label={
          audioState === "loading"
            ? `Memuat audio ayat ${ayah.numberInSurah}`
            : audioState === "playing"
              ? `Hentikan audio ayat ${ayah.numberInSurah}`
              : `Putar audio ayat ${ayah.numberInSurah}`
        }
      >
        {audioState === "playing" ? "Berhenti" : audioState === "loading" ? "Memuat…" : "Dengar"}
      </ActionButton>

      <ActionButton
        onClick={onToggleBookmark}
        active={bookmarked}
        label={bookmarked ? "Hapus bookmark ayat ini" : "Bookmark ayat ini"}
      >
        {bookmarked ? "Tersimpan" : "Bookmark"}
      </ActionButton>

      <ActionButton onClick={onCopy} label="Salin ayat dan terjemahan">
        {copied ? "Tersalin" : "Salin"}
      </ActionButton>

      <a
        href={`${TAFSIR_BASE_URL}/${surah.number}/${ayah.numberInSurah}`}
        target="_blank"
        rel="noreferrer"
        aria-label={`Baca tafsir ${surah.englishName} ayat ${ayah.numberInSurah} di quran.com`}
        className="motion-fade rounded-sm border border-border px-3 py-1.5 text-xs font-semibold text-muted hover:border-primary hover:text-text"
      >
        Tafsir ↗
      </a>
    </div>
  );
}

function ActionButton({
  children,
  onClick,
  label,
  active = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  label: string;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      className={`motion-fade rounded-sm border px-3 py-1.5 text-xs font-semibold ${
        active
          ? "border-primary bg-primary-soft text-primary"
          : "border-border text-muted hover:border-primary hover:text-text"
      }`}
    >
      {children}
    </button>
  );
}

function toArabicIndic(value: number): string {
  const digits = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];
  return String(value)
    .split("")
    .map((d) => digits[Number(d)])
    .join("");
}
