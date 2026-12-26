import type { Metadata, Viewport } from "next";
import { Amiri_Quran } from "next/font/google";
import type { ReactNode } from "react";

import { SearchOverlay } from "../src/components/SearchOverlay";
import { ServiceWorkerRegistrar } from "../src/components/ServiceWorkerRegistrar";
import { SiteFooter } from "../src/components/SiteFooter";
import { SiteHeader } from "../src/components/SiteHeader";
import { StoreHydrator } from "../src/components/StoreHydrator";
import { SITE_URL } from "../src/lib/site";

import "./globals.css";

/**
 * Amiri Quran self-hosted via next/font (downloaded at build time, served
 * from our own origin): no runtime request to Google Fonts, so it stays
 * private and works offline in the PWA. Exposed as --font-amiri-quran for
 * the `font-arabic` theme token in globals.css.
 */
const amiriQuran = Amiri_Quran({
  weight: "400",
  subsets: ["arabic", "latin"],
  variable: "--font-amiri-quran",
  // Fallback fonts can misplace Uthmani marks: wait for the preloaded face
  // instead of flashing (and reflowing) the ayat in another one.
  display: "block",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Al-Quran",
    template: "%s — Al-Quran",
  },
  description:
    "Baca Al-Quran dengan terjemahan Kemenag RI dan English, audio per ayat, bookmark, dan jadwal sholat.",
  openGraph: {
    type: "website",
    siteName: "Al-Quran — Efektif",
    locale: "id_ID",
    url: "/",
    images: [{ url: "/icons/icon-1024.png", width: 1024, height: 1024 }],
  },
  icons: {
    icon: "/icons/favicon-64.png",
    apple: "/icons/icon-1024.png",
  },
};

export const viewport: Viewport = {
  // Synced to the chosen theme by StoreHydrator.
  themeColor: "#1f5c3d",
  width: "device-width",
  initialScale: 1,
};

/**
 * Applies the persisted theme before first paint. Light paper is the
 * default, so only an explicit "dark" choice flips the attribute. Also flags
 * a saved reading position so the home page can reserve the resume card, and
 * Apple keyboards so shortcut hints show the right key without a layout shift.
 */
const themeBootstrap = `(function(){if(/Mac|iPhone|iPad/.test(navigator.platform))document.documentElement.dataset.mac="1";try{var s=JSON.parse(localStorage.getItem("quran-store")||"{}");var t=s.state&&s.state.theme;document.documentElement.dataset.theme=t==="dark"?"dark":"light";if(s.state&&s.state.lastViewed)document.documentElement.dataset.resume="1";}catch(e){document.documentElement.dataset.theme="light";}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id" data-theme="light" suppressHydrationWarning className={amiriQuran.variable}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body className="min-h-dvh bg-canvas text-text">
        <StoreHydrator />
        <ServiceWorkerRegistrar />
        <a
          href="#konten"
          className="sr-only rounded-sm bg-base px-4 py-3 text-sm font-bold text-primary focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
        >
          Lewati ke konten
        </a>
        <SiteHeader />
        <main
          id="konten"
          tabIndex={-1}
          className="mx-auto min-h-dvh w-full max-w-3xl px-4 pb-24 outline-none"
        >
          {children}
        </main>
        <SiteFooter />
        <SearchOverlay />
      </body>
    </html>
  );
}
