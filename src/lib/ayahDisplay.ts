import { TRANSLATION_SOURCES } from "../data/translation-sources";
import type { Ayah } from "./types";

export function resolveTranslation(ayah: Ayah, identifier: string): string {
  if (identifier === "id.indonesian") return ayah.translationId;
  if (identifier === "en.sahih") return ayah.translationEn;
  return ayah.translations?.[identifier] ?? "";
}

export function translationLabel(identifier: string): string {
  return TRANSLATION_SOURCES.find((s) => s.identifier === identifier)?.label ?? identifier;
}

const ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export function toArabicIndic(value: number): string {
  return String(value).replace(/\d/g, (digit) => ARABIC_INDIC_DIGITS[Number(digit)]);
}
