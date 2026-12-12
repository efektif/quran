import type { Metadata, Viewport } from "next";
import { Amiri_Quran } from "next/font/google";
import type { ReactNode } from "react";

import { SearchOverlay } from "../src/components/SearchOverlay";
import { ServiceWorkerRegistrar } from "../src/components/ServiceWorkerRegistrar";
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
  display: "swap",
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
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#1d1811" },
    { media: "(prefers-color-scheme: light)", color: "#1f5c3d" },
  ],
  width: "device-width",
  initialScale: 1,
};

/**
 * Applies the persisted theme before first paint. Light paper is the
 * default, so only an explicit "dark" choice flips the attribute.
 */
const themeBootstrap = `(function(){try{var s=JSON.parse(localStorage.getItem("quran-store")||"{}");var t=s.state&&s.state.theme;document.documentElement.dataset.theme=t==="dark"?"dark":"light";}catch(e){document.documentElement.dataset.theme="light";}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id" data-theme="light" suppressHydrationWarning className={amiriQuran.variable}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body className="min-h-dvh bg-canvas text-text">
        <StoreHydrator />
        <ServiceWorkerRegistrar />
        <SiteHeader />
        <main className="mx-auto w-full max-w-3xl px-4 pb-24">{children}</main>
        <SearchOverlay />
      </body>
    </html>
  );
}
