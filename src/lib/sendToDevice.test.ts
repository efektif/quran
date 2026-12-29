import { describe, expect, it } from "vitest";

import { safeLinkUrl } from "../../vendor/@efektif/sync";
import { ayahSendInput } from "./sendToDevice";

describe("ayahSendInput", () => {
  it("builds a link to the last ayah read that the receiver can open", () => {
    const input = ayahSendInput({ surahNumber: 2, ayahNumber: 255, timestamp: 1 });
    expect(input).toEqual({
      title: "QS. Al-Baqara (2):255",
      content: "https://quran.efektif.app/surah/2/?ayat=255",
    });
    expect(safeLinkUrl(input!.content)).toBe(input!.content);
  });

  it("is empty before any reading, or for an unknown surah", () => {
    expect(ayahSendInput(null)).toBeNull();
    expect(ayahSendInput({ surahNumber: 115, ayahNumber: 1, timestamp: 1 })).toBeNull();
  });
});
