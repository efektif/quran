import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { JsonLd } from "../../../src/components/JsonLd";
import { SurahReader } from "../../../src/components/SurahReader";
import { SURAH_INDEX } from "../../../src/data/surah-index";
import { getSurah, isValidSurahNumber } from "../../../src/lib/quran";
import { buildBreadcrumbJsonLd, buildPageMetadata, buildSurahSeo } from "../../../src/lib/seo";

interface SurahPageProps {
  params: Promise<{ number: string }>;
}

export function generateStaticParams() {
  return SURAH_INDEX.map((surah) => ({ number: String(surah.number) }));
}

export async function generateMetadata({ params }: SurahPageProps): Promise<Metadata> {
  const { number } = await params;
  const surahNumber = Number(number);
  if (!isValidSurahNumber(surahNumber)) return { title: "Surah tidak ditemukan" };
  const seo = buildSurahSeo(surahNumber);
  return buildPageMetadata({
    title: seo.title,
    description: seo.description,
    path: seo.path,
    ogTitle: `${seo.title} — Al-Quran`,
  });
}

export default async function SurahPage({ params }: SurahPageProps) {
  const { number } = await params;
  const surahNumber = Number(number);
  if (!isValidSurahNumber(surahNumber)) notFound();

  const seo = buildSurahSeo(surahNumber);
  const surah = await getSurah(surahNumber);
  const prev = surahNumber > 1 ? SURAH_INDEX[surahNumber - 2] : null;
  const next = surahNumber < 114 ? SURAH_INDEX[surahNumber] : null;

  return (
    <>
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Al-Quran", path: "/" },
          { name: `Surah ${seo.latin}`, path: seo.path },
        ])}
      />
      <SurahReader surah={surah} prev={prev ?? null} next={next ?? null} />
    </>
  );
}
