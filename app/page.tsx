import type { Metadata } from "next";

import { AlKahfReminder } from "../src/components/AlKahfReminder";
import { HomeClient } from "../src/components/HomeClient";
import { JsonLd } from "../src/components/JsonLd";
import { PrayerWidget } from "../src/components/PrayerWidget";
import { ReviewWidget } from "../src/components/ReviewWidget";
import { SURAH_INDEX } from "../src/data/surah-index";
import { getJuzMap } from "../src/lib/quran";
import {
  HOME_DESCRIPTION,
  HOME_TITLE,
  buildPageMetadata,
  buildWebsiteJsonLd,
} from "../src/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  path: "/",
  ogTitle: HOME_TITLE,
});

export default async function HomePage() {
  const juzMap = await getJuzMap();

  return (
    <>
      <JsonLd data={buildWebsiteJsonLd()} />
      <div className="border-b-[3px] border-double border-gold/60 pt-6 pb-4 text-center">
        <h1 className="font-display text-3xl font-bold text-text">Al-Quran</h1>
        <p className="mt-1 text-sm text-muted italic">
          Terjemahan Kemenag RI &amp; Saheeh International
        </p>
      </div>
      <div className="mt-4">
        <PrayerWidget />
      </div>
      <ReviewWidget />
      <HomeClient surahs={SURAH_INDEX} juzMap={juzMap} />
      <AlKahfReminder />
    </>
  );
}
