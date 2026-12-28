import type { Metadata } from "next";

import { BookmarksClient } from "../../src/components/BookmarksClient";
import { buildPageMetadata } from "../../src/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Bookmark",
  description: "Ayat-ayat yang kamu simpan untuk dibaca kembali.",
  path: "/bookmarks/",
  ogTitle: "Bookmark — Al-Quran",
  robots: { index: false, follow: false },
});

export default function BookmarksPage() {
  return <BookmarksClient />;
}
