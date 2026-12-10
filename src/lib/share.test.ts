import { describe, expect, test } from "vitest";

import { ayahCitation, ayahShareText, ayahUrl } from "./share";
import type { Ayah, Surah } from "./types";

const surah = { number: 2, englishName: "Al-Baqarah" } as Surah;
const ayah = { numberInSurah: 255, text: "ٱللَّهُ لَآ إِلَٰهَ إِلَّا هُوَ" } as Ayah;

describe("ayah sharing", () => {
  test("builds the ?ayat= deep link on the canonical origin", () => {
    expect(ayahUrl(2, 255)).toBe("https://quran.efektif.app/surah/2/?ayat=255");
  });

  test("citation names surah and ayah", () => {
    expect(ayahCitation(surah, ayah)).toBe("QS. Al-Baqarah (2):255");
  });

  test("share text keeps Arabic, translations and citation, dropping empties", () => {
    const text = ayahShareText(surah, ayah, ["Terjemahan", null, "", undefined, "Translation"]);
    expect(text).toBe(`${ayah.text}\n\nTerjemahan\n\nTranslation\n\nQS. Al-Baqarah (2):255`);
  });
});
