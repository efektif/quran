export type ChangelogRelease = {
  date: string;
  items: string[];
};

/** User-facing releases, newest first. Sourced from git history and CHANGELOG.md. */
export const CHANGELOG_RELEASES: ChangelogRelease[] = [
  {
    date: "2026-12-31",
    items: [
      "Runtunan Murajaah (v2.2.0): lihat berapa hari beruntun kamu Murajaah dan titik 7 hari terakhir, di Beranda dan halaman Bookmark. Hari ini yang belum diisi tidak memutus runtunan kemarin. Catatan harinya hanya ada di perangkat ini dan belum ikut cadangan atau sinkronisasi.",
      "Cadangan lokal (v2.1.0): unduh dan gabungkan bookmark, catatan, progres khatam, dan jadwal Murajaah dari file JSON. Lihat jumlah perubahan sebelum memulihkan.",
      "Pengingat Murajaah: pilih jam di halaman Bookmark, lalu impor file .ics ke aplikasi kalender untuk pengingat harian.",
      "Sinkronisasi Jadwal Murajaah (opsional): jadwal dan progres Murajaah Harian kini bisa ikut tersinkron terenkripsi antar perangkat lewat kategori “Jadwal Murajaah” di Sync & Perangkat. Mati secara bawaan sampai kamu nyalakan.",
      "Beranda kini menampilkan “Murajaah Hari Ini”: jumlah ayat yang menunggu diulang, atau tanda selesai beserta jadwal berikutnya. Kartu ini hanya muncul kalau kamu sudah menjadwalkan ayat.",
      "Murajaah Harian: jadwalkan ayat dari Bookmark (satu per satu atau per tag), coba ingat dulu, lalu nilai Ulangi, Lancar, atau Hafal. Ayat kembali setelah 1, 3, 7, 14, atau 30 hari. Jadwal dan penilaianmu hanya tersimpan di perangkat ini.",
    ],
  },
  {
    date: "2026-12-30",
    items: [
      "Pemutar audio: kecepatan 0.75×, 1×, atau 1.25×, dan timer tidur 15, 30, 60 menit atau sampai akhir ayat.",
      "Catatan & tag: tulis renungan per ayat dari halaman Bookmark, kelompokkan dengan tag, dan cari lagi. Ikut tersinkron hanya kalau kamu nyalakan.",
      "Murajaah: ulangi rentang ayat 2×, 3×, 5×, atau terus-menerus dari pemutar audio. Pengulangan tidak menambah halaman di Khatam Planner.",
      "Khatam Planner: pilih target 30, 60, 90 hari atau sendiri, lihat bacaan harianmu, dan lanjut dari halaman berikutnya. Rencana ikut tersinkron ke perangkatmu.",
    ],
  },
  {
    date: "2026-12-29",
    items: [
      "Sync & Perangkat: bookmark, posisi baca, progres khatam, dan pengaturan bisa ikut ke semua perangkatmu, terenkripsi ujung ke ujung dan tanpa perlu daftar.",
      "Progres khatam tidak berkurang saat kamu kembali ke ayat sebelumnya.",
      "Dua tab yang terbuka bersamaan tidak lagi saling menimpa bookmark.",
    ],
  },
  {
    date: "2026-12-26",
    items: [
      "Pencarian baru: tekan Ctrl+K atau ⌘K untuk langsung ke surah, ayat (Al-Baqarah 282), atau juz (juz 30).",
      "Ganti mode bacaan, tema, dan terjemahan, atau buka ayat acak langsung dari pencarian.",
      "Bacaan terakhir dan bookmark langsung muncul saat pencarian dibuka.",
    ],
  },
  {
    date: "2026-12-25",
    items: [
      "Tautan ayat, bookmark, pencarian, dan Lanjutkan membaca kini langsung membuka ayat yang dituju.",
      "Mode Scroll: tombol aksi pindah ke bawah layar dan tetap terjangkau pada ayat panjang.",
      "Pencarian bisa langsung membuka surah atau ayat, misalnya 2:255 atau Yasin.",
      "Pintasan keyboard: J dan K untuk pindah ayat, garis miring untuk mencari. Bisa dimatikan di Pengaturan.",
      "Pengingat Al-Kahf tidak lagi menutupi daftar surah.",
    ],
  },
  {
    date: "2026-07-24",
    items: [
      "Pengingat Surah Al-Kahf saat dibuka Kamis malam atau Jumat, dengan tombol langsung baca surah.",
      "Halaman Changelog in-app untuk melihat pembaruan produk.",
      "Perbaikan tap daftar Surah yang tidak membuka reader.",
      "Desain native sekarang dimiliki aplikasi sehingga instalasi dan deployment tidak membutuhkan repository UI terpisah.",
    ],
  },
  {
    date: "2026-07-21",
    items: [
      "Mengadopsi System One: aksen biru primer dan palet netral yang selaras dengan suite Efektif.",
    ],
  },
  {
    date: "2026-07-18",
    items: [
      "Terjemahan Indonesia lengkap untuk 6.236 ayat dari edisi Kementerian Agama RI (QuranEnc), termasuk catatan terjemahan bila tersedia.",
      "Halaman ayat bisa digulir agar teks Arab, terjemahan, dan catatan panjang tetap terbaca.",
    ],
  },
  {
    date: "2026-07-17",
    items: [
      "Navigasi dipindah ke Expo Router dengan rute bersama untuk web, iOS, dan Android.",
      "UI list dan reader mengikuti arah visual flat, border-first ala Efektif Tools.",
      "Linting dan formatting distandarkan ke Oxlint dan Oxfmt.",
    ],
  },
  {
    date: "2026-06-12",
    items: ["Radius chrome mobile diselaraskan dengan token radius Efektif native."],
  },
  {
    date: "2026-06-06",
    items: ["Tampilan Quran diselaraskan dengan arah visual Efektif Tools."],
  },
  {
    date: "2026-05-15",
    items: ["Tautan About di daftar Surah yang membuka profil Moriz Kay."],
  },
  {
    date: "2026-05-14",
    items: [
      "List dan reader memakai primitif @efektif/native.",
      "Tema Quran dipusatkan lewat kontrak provider Efektif native.",
    ],
  },
  {
    date: "2026-04-18",
    items: ["Tombol Baca Tafseer per ayat yang membuka halaman tafseer di quran.com."],
  },
  {
    date: "2026-01-21",
    items: [
      "Lanjutkan Membaca: posisi bacaan terakhir disimpan dan bisa dilanjutkan dari daftar Surah.",
      "Penyimpanan posisi diganti ke expo-secure-store agar kompatibel dengan Expo Go.",
    ],
  },
  {
    date: "2026-01-20",
    items: ["Rilis awal pembaca Al-Quran dengan daftar Surah dan pembaca ayat."],
  },
];
