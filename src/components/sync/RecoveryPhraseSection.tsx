"use client";

import { useState } from "react";

import { downloadText } from "../../lib/downloadText";
import { useSyncStore } from "../../lib/syncSettings";
import { CopyButton, primaryButton, secondaryButton, Section } from "./ui";

const recoveryKit = (phrase: string) => `AL-QURAN EFEKTIF: FRASA PEMULIHAN

Simpan 24 kata ini di tempat aman. Siapa pun yang memilikinya bisa membuka
data sinkronisasimu. Efektif tidak menyimpannya dan tidak bisa memulihkannya.

${phrase
  .split(" ")
  .map((word, index) => `${String(index + 1).padStart(2)}. ${word}`)
  .join("\n")}

Dalam satu baris:
${phrase}

Cara memakai: buka ${window.location.origin}/sync/ di perangkat baru, pilih
Hubungkan perangkat, lalu Frasa.
`;

/** The phrase exists in memory only, from creating the vault until it is confirmed as saved. */
export function RecoveryPhraseSection() {
  const phrase = useSyncStore((store) => store.recoveryPhrase);
  const [revealed, setRevealed] = useState(false);

  if (phrase === null) {
    return (
      <Section
        title="Frasa pemulihan"
        description="24 kata yang muncul saat sinkronisasi dimulai. Demi keamanan, frasa tidak disimpan di perangkat ini, jadi tidak bisa ditampilkan lagi. Jika hilang, hentikan sinkronisasi di semua perangkat, lalu mulai lagi untuk mendapat frasa baru."
      />
    );
  }

  return (
    <Section
      title="Simpan frasa pemulihanmu"
      description="Satu-satunya cara membuka datamu jika semua perangkatmu hilang. Efektif tidak bisa memulihkannya, dan frasa ini hanya ditampilkan sekarang."
    >
      <ol
        aria-label="24 kata pemulihan"
        className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-sm border border-border bg-canvas p-3 text-sm sm:grid-cols-3"
      >
        {phrase.split(" ").map((word, index) => (
          // Words can repeat, their position cannot.
          <li key={`word-${index + 1}`} className="flex gap-2 text-text">
            <span className="w-6 shrink-0 text-right text-muted tabular-nums">{index + 1}.</span>
            {revealed ? word : <span aria-label="tersembunyi">••••••</span>}
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={revealed}
          onClick={() => setRevealed((value) => !value)}
          className={secondaryButton}
        >
          {revealed ? "Sembunyikan" : "Tampilkan"}
        </button>
        <CopyButton text={phrase} label="Salin" />
        <button
          type="button"
          onClick={() => downloadText("frasa-pemulihan-quran.txt", recoveryKit(phrase))}
          className={secondaryButton}
        >
          Unduh .txt
        </button>
      </div>
      <button
        type="button"
        onClick={() => useSyncStore.setState({ recoveryPhrase: null })}
        className={`${primaryButton} mt-3 w-full sm:w-auto`}
      >
        Sudah saya simpan
      </button>
    </Section>
  );
}
