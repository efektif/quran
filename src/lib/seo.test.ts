import { describe, expect, test } from "vitest";

import juzMap from "../../public/data/juz-map.json";
import {
  HOME_DESCRIPTION,
  HOME_TITLE,
  buildBreadcrumbJsonLd,
  buildJuzSeo,
  buildPageMetadata,
  buildSurahSeo,
  buildWebsiteJsonLd,
} from "./seo";
import { DEFAULT_OG_IMAGE, SITE_NAME, SITE_URL } from "./site";

describe("seo helpers", () => {
  test("buildPageMetadata sets canonical, openGraph, and optional robots", () => {
    const meta = buildPageMetadata({
      title: "Bookmark",
      description: "Saved ayahs.",
      path: "/bookmarks/",
      ogTitle: "Bookmark — Al-Quran",
      robots: { index: false, follow: false },
    });

    expect(meta.alternates?.canonical).toBe("/bookmarks/");
    expect(meta.openGraph).toEqual({
      type: "website",
      siteName: SITE_NAME,
      locale: "id_ID",
      title: "Bookmark — Al-Quran",
      description: "Saved ayahs.",
      url: "/bookmarks/",
      images: [DEFAULT_OG_IMAGE],
    });
    expect(meta.robots).toEqual({ index: false, follow: false });
  });

  test("buildSurahSeo uses Indonesian names and avoids duplicating identical meaning", () => {
    const yasin = buildSurahSeo(36);
    expect(yasin.title).toBe("Surah Yasin: Arab dan Terjemahan");
    expect(yasin.path).toBe("/surah/36/");
    expect(yasin.description).not.toContain("(Yasin)");
    expect(yasin.description).toContain("83 ayat");
    expect(yasin.description).toContain("Makiyah");

    const fatihah = buildSurahSeo(1);
    expect(fatihah.title).toBe("Surah Al-Fatihah: Arab dan Terjemahan");
    expect(fatihah.description).toContain("(Pembukaan)");
    expect(fatihah.description).toContain("7 ayat");
  });

  test("buildJuzSeo handles cross-surah, intra-surah, ayah-1 boundaries, and juz 30", () => {
    const juz1 = buildJuzSeo(1, juzMap);
    expect(juz1.title).toBe("Juz 1 (Al-Fatihah – Al-Baqarah)");
    expect(juz1.description).toContain("Al-Fatihah 1 – Al-Baqarah 141");

    const juz2 = buildJuzSeo(2, juzMap);
    expect(juz2.title).toBe("Juz 2 (Al-Baqarah 142–252)");
    expect(juz2.description).toContain("Al-Baqarah 142–252");

    const juz14 = buildJuzSeo(14, juzMap);
    expect(juz14.title).toBe("Juz 14 (Al-Hijr – An-Nahl)");
    expect(juz14.description).toContain("Al-Hijr 1 – An-Nahl 128");

    const juz30 = buildJuzSeo(30, juzMap);
    expect(juz30.title).toBe("Juz 30 (An-Naba' – An-Nas)");
    expect(juz30.description).toContain("An-Naba' 1 – An-Nas 6");
    expect(juz30.path).toBe("/juz/30/");
  });

  test("JSON-LD builders produce valid schema.org payloads", () => {
    expect(buildWebsiteJsonLd()).toEqual({
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      inLanguage: "id",
      description: HOME_DESCRIPTION,
    });

    expect(HOME_TITLE.length).toBeGreaterThan(20);

    expect(
      buildBreadcrumbJsonLd([
        { name: "Al-Quran", path: "/" },
        { name: "Surah Yasin", path: "/surah/36/" },
      ]),
    ).toEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Al-Quran", item: `${SITE_URL}/` },
        { "@type": "ListItem", position: 2, name: "Surah Yasin", item: `${SITE_URL}/surah/36/` },
      ],
    });
  });
});
