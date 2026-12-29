import type { Metadata } from "next";

import { SyncClient } from "../../src/components/sync/SyncClient";
import { buildPageMetadata } from "../../src/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Sync & Perangkat",
  description:
    "Bookmark, posisi baca, dan pengaturanmu di semua perangkat, terenkripsi ujung ke ujung.",
  path: "/sync/",
  ogTitle: "Sync & Perangkat — Al-Quran",
  robots: { index: false, follow: false },
});

export default function SyncPage() {
  return <SyncClient />;
}
