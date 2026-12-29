import { SURAH_INDEX } from "../data/surah-index";
import { ayahUrl } from "./share";
import type { LastViewed } from "./store";

/** The last ayah read, as something to send; null before any reading. */
export function ayahSendInput(lastViewed: LastViewed | null): { title: string; content: string } | null {
  if (lastViewed === null) return null;
  const { surahNumber, ayahNumber } = lastViewed;
  const surah = SURAH_INDEX[surahNumber - 1];
  if (surah === undefined) return null;
  return {
    title: `QS. ${surah.englishName} (${surahNumber}):${ayahNumber}`,
    content: ayahUrl(surahNumber, ayahNumber),
  };
}
