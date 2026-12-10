import { SITE_URL } from "./site";
import type { Ayah, Surah } from "./types";

/** Deep link that opens the reader scrolled to one ayah (`?ayat=` is read by SurahReader). */
export function ayahUrl(surahNumber: number, ayahNumber: number): string {
  return `${SITE_URL}/surah/${surahNumber}/?ayat=${ayahNumber}`;
}

/** Citation line appended to shared/copied ayah text, e.g. "QS. Al-Baqarah (2):255". */
export function ayahCitation(surah: Surah, ayah: Ayah): string {
  return `QS. ${surah.englishName} (${surah.number}):${ayah.numberInSurah}`;
}

/**
 * Plain-text form of an ayah for clipboard/share targets: Arabic, the
 * selected translations, then the citation. The URL is added by shareAyah
 * (Web Share takes it separately; clipboard gets it as a final line).
 */
export function ayahShareText(
  surah: Surah,
  ayah: Ayah,
  translations: Array<string | null | undefined>,
): string {
  const parts = [ayah.text, ...translations.filter(Boolean), ayahCitation(surah, ayah)];
  return parts.join("\n\n");
}

export type ShareOutcome = "shared" | "copied" | "failed";

/**
 * Share an ayah via the Web Share API when available (mobile), otherwise
 * copy text + citation + link to the clipboard. User-cancelled share sheets
 * report "failed" so callers show no feedback.
 */
export async function shareAyah(
  surah: Surah,
  ayah: Ayah,
  translations: Array<string | null | undefined>,
): Promise<ShareOutcome> {
  const text = ayahShareText(surah, ayah, translations);
  const url = ayahUrl(surah.number, ayah.numberInSurah);
  // Only called from client event handlers, so navigator always exists;
  // `share` is feature-detected (not in every browser's TS lib types).
  const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> };
  if (typeof nav.share === "function") {
    try {
      await nav.share({ title: ayahCitation(surah, ayah), text, url });
      return "shared";
    } catch {
      return "failed";
    }
  }
  try {
    await nav.clipboard.writeText(`${text}\n${url}`);
    return "copied";
  } catch {
    return "failed";
  }
}
