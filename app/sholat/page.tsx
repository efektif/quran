import type { Metadata } from "next";

import { SholatClient } from "../../src/components/SholatClient";
import { buildPageMetadata } from "../../src/lib/seo";

const DESCRIPTION =
  "Jadwal sholat akurat dengan metode Kemenag RI — dihitung langsung di perangkat, bekerja offline untuk lokasi mana pun.";

export const metadata: Metadata = buildPageMetadata({
  title: "Jadwal Sholat",
  description: DESCRIPTION,
  path: "/sholat/",
  ogTitle: "Jadwal Sholat — Al-Quran",
});

export default function SholatPage() {
  return <SholatClient />;
}
