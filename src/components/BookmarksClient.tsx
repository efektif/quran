"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { SURAH_INDEX } from "../data/surah-index";
import { useHasHydrated, useQuranStore } from "../lib/store";

export function BookmarksClient() {
  const hydrated = useHasHydrated();
  const bookmarks = useQuranStore((state) => state.bookmarks);
  const toggleBookmark = useQuranStore((state) => state.toggleBookmark);

  const [removed, setRemoved] = useState<{ surah: number; ayah: number } | null>(null);

  const remove = (surah: number, ayah: number) => {
    toggleBookmark(surah, ayah);
    setRemoved({ surah, ayah });
  };

  const undo = () => {
    if (!removed) return;
    const restored = bookmarks.some((b) => b.surah === removed.surah && b.ayah === removed.ayah);
    if (!restored) toggleBookmark(removed.surah, removed.ayah);
    setRemoved(null);
  };

  const groups = useMemo(() => {
    const bySurah = new Map<number, number[]>();
    for (const bookmark of [...bookmarks].sort((a, b) => b.createdAt - a.createdAt)) {
      const list = bySurah.get(bookmark.surah) ?? [];
      list.push(bookmark.ayah);
      bySurah.set(bookmark.surah, list);
    }
    return [...bySurah.entries()]
      .map(([surahNumber, ayahs]) => ({
        meta: SURAH_INDEX[surahNumber - 1],
        ayahs: [...ayahs].sort((a, b) => a - b),
      }))
      .filter((group) => group.meta);
  }, [bookmarks]);

  if (!hydrated) {
    return (
      <div className="py-6">
        <h1 className="font-display text-2xl font-bold text-text">Bookmark</h1>
        <p className="mt-6 text-sm text-muted" role="status">
          Memuat bookmark…
        </p>
      </div>
    );
  }

  return (
    <div className="py-6">
      <h1 className="font-display text-2xl font-bold text-text">Bookmark</h1>

      {groups.length === 0 ? (
        <div className="mt-8 rounded-sm border border-border bg-base p-8 text-center">
          <p className="text-sm text-muted">
            Belum ada bookmark. Buka surah lalu tekan tombol Bookmark pada ayat mana pun.
          </p>
          <Link
            href="/"
            className="motion-fade mt-4 inline-flex min-h-11 items-center rounded-sm bg-primary px-4 text-sm font-bold text-on-primary"
          >
            Mulai membaca
          </Link>
        </div>
      ) : (
        <div className="mt-6 flex flex-col gap-6">
          {groups.map((group) => (
            <section key={group.meta.number} aria-label={group.meta.englishName}>
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="font-display text-base font-bold text-text">
                  {group.meta.number}. {group.meta.englishName}
                </h2>
                <span className="font-arabic text-lg text-primary">{group.meta.name}</span>
              </div>
              <ul className="flex flex-col gap-2">
                {group.ayahs.map((ayah) => (
                  <li key={ayah} className="flex items-center gap-2">
                    <Link
                      href={`/surah/${group.meta.number}/?ayat=${ayah}`}
                      aria-label={`Buka ${group.meta.englishName} ayat ${ayah}`}
                      className="motion-fade flex min-h-12 flex-1 items-center justify-between rounded-sm border border-border bg-base px-4 py-3 hover:border-primary"
                    >
                      <span className="text-sm font-medium text-text">Ayat {ayah}</span>
                      <span className="text-muted" aria-hidden>
                        →
                      </span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => remove(group.meta.number, ayah)}
                      aria-label={`Hapus bookmark ${group.meta.englishName} ayat ${ayah}`}
                      className="motion-fade min-h-12 rounded-sm px-3 text-sm font-semibold text-muted hover:text-text"
                    >
                      Hapus
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <div role="status" className="fixed inset-x-0 bottom-0 z-30">
        {removed ? (
          <div className="border-t border-border bg-base">
            <div className="mx-auto flex min-h-14 w-full max-w-3xl items-center justify-between gap-3 px-4">
              <p className="text-sm text-text">
                Bookmark {SURAH_INDEX[removed.surah - 1].englishName} {removed.ayah} dihapus.
              </p>
              <button
                type="button"
                onClick={undo}
                className="motion-fade min-h-11 rounded-sm px-3 text-sm font-bold text-primary hover:bg-surface"
              >
                Urungkan
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
