import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Halaman tidak ditemukan" };

export default function NotFound() {
  return (
    <div className="py-16 text-center">
      <h1 className="font-display text-2xl font-bold text-text">Halaman tidak ditemukan</h1>
      <p className="mt-2 text-sm text-muted">
        Alamat ini tidak ada. Surah bernomor 1–114 dan juz 1–30.
      </p>
      <Link
        href="/"
        className="motion-fade mt-6 inline-flex min-h-11 items-center rounded-sm bg-primary px-4 text-sm font-bold text-on-primary"
      >
        Buka daftar surah
      </Link>
    </div>
  );
}
