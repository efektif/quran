import type { Metadata } from "next";

import { KhatamClient } from "../../src/components/KhatamClient";
import { buildPageMetadata } from "../../src/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Khatam Planner",
  description: "Tentukan target khatam dan lihat bacaan harianmu.",
  path: "/khatam/",
  ogTitle: "Khatam Planner — Al-Quran",
  robots: { index: false, follow: false },
});

export default function KhatamPage() {
  return <KhatamClient />;
}
