import type { Metadata } from "next";

import { SURAH_INDEX } from "../data/surah-index";
import { SURAH_NAMES_ID } from "../data/surah-names-id";
import { DEFAULT_OG_IMAGE, SITE_NAME, SITE_URL } from "./site";
import type { JuzStart } from "./types";

export const HOME_TITLE = "Al-Quran Online — Arab, Terjemahan Kemenag RI & Audio";
export const HOME_DESCRIPTION =
  "Baca Al-Quran online lengkap 30 juz dengan teks Arab Utsmani, terjemahan Kemenag RI dan English, audio per ayat, pencarian cepat, bookmark, dan jadwal sholat.";

interface PageMetadataInput {
  title: Metadata["title"];
  description: string;
  /** Trailing-slash path without query string, e.g. "/" or "/surah/36/". */
  path: string;
  ogTitle: string;
  robots?: Metadata["robots"];
}

export function buildPageMetadata({
  title,
  description,
  path,
  ogTitle,
  robots,
}: PageMetadataInput): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: "id_ID",
      title: ogTitle,
      description,
      url: path,
      images: [DEFAULT_OG_IMAGE],
    },
    ...(robots ? { robots } : {}),
  };
}

export function buildSurahSeo(surahNumber: number) {
  const meta = SURAH_INDEX[surahNumber - 1];
  const [latin, meaning] = SURAH_NAMES_ID[surahNumber - 1];
  const revelation = meta.revelationType === "Meccan" ? "Makiyah" : "Madaniyah";
  const meaningPart = meaning.toLowerCase() === latin.toLowerCase() ? "" : ` (${meaning})`;
  const title = `Surah ${latin}: Arab dan Terjemahan`;
  const description = `Baca Surah ${latin}${meaningPart} (${meta.name}) — ${meta.numberOfAyahs} ayat, ${revelation}. Lengkap dengan teks Arab Utsmani, terjemahan Kemenag RI dan English, serta audio per ayat.`;

  return { latin, meaning, title, description, path: `/surah/${surahNumber}/` };
}

export function buildJuzSeo(juzNumber: number, juzMap: JuzStart[]) {
  const start = juzMap[juzNumber - 1];
  const end = juzNumber < 30 ? juzMap[juzNumber] : null;
  const endSurahNumber = end ? (end.ayahNumber === 1 ? end.surahNumber - 1 : end.surahNumber) : 114;
  const endAyahNumber =
    end && end.ayahNumber > 1 ? end.ayahNumber - 1 : SURAH_INDEX[endSurahNumber - 1].numberOfAyahs;

  const [startLatin] = SURAH_NAMES_ID[start.surahNumber - 1];
  const [endLatin] = SURAH_NAMES_ID[endSurahNumber - 1];
  const sameSurah = start.surahNumber === endSurahNumber;
  const title = sameSurah
    ? `Juz ${juzNumber} (${startLatin} ${start.ayahNumber}–${endAyahNumber})`
    : `Juz ${juzNumber} (${startLatin} – ${endLatin})`;
  const rangeText = sameSurah
    ? `${startLatin} ${start.ayahNumber}–${endAyahNumber}`
    : `${startLatin} ${start.ayahNumber} – ${endLatin} ${endAyahNumber}`;
  const description = `Baca Al-Quran Juz ${juzNumber} (${rangeText}) lengkap dengan teks Arab Utsmani dan tautan ke terjemahan Kemenag RI serta audio per ayat.`;

  return { title, description, path: `/juz/${juzNumber}/` };
}

export function buildWebsiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: `${SITE_URL}/`,
    inLanguage: "id",
    description: HOME_DESCRIPTION,
  };
}

export interface BreadcrumbItem {
  name: string;
  /** Trailing-slash path, e.g. "/" or "/surah/36/". */
  path: string;
}

export function buildBreadcrumbJsonLd(items: BreadcrumbItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: `${SITE_URL}${item.path}`,
    })),
  };
}
