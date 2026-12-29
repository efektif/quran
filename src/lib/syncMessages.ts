import { SyncError, type SyncErrorCode } from "../../vendor/@efektif/sync";

const MESSAGES: Partial<Record<SyncErrorCode, string>> = {
  already_initialized: "Perangkat ini sudah tersinkron.",
  clock_skew: "Jam perangkat ini meleset. Perbaiki tanggal dan waktunya, lalu coba lagi.",
  decrypt_failed: "Tidak bisa dibuka. Periksa passphrase atau kodenya, lalu coba lagi.",
  device_revoked: "Akses perangkat ini sudah dicabut dari perangkat lain.",
  insufficient_access:
    "Kode ini dari aplikasi Efektif lain dan tidak mencakup Al-Quran. Gunakan frasa pemulihan.",
  invalid_backup: "Berkas ini bukan cadangan Efektif Sync yang valid.",
  invalid_mnemonic:
    "Frasa pemulihan tidak cocok. Periksa ejaan dan urutan 24 katanya, lalu coba lagi.",
  invalid_pairing: "Kode tidak dikenali atau sudah selesai dipakai. Buat kode baru.",
  network: "Server sinkronisasi tidak bisa dihubungi. Periksa koneksi, lalu coba lagi.",
  not_found: "Data sinkronisasi ini tidak ada di server yang dipakai. Periksa alamat servernya.",
  pairing_expired: "Kode sudah kedaluwarsa. Buat kode baru.",
  pairing_used: "Kode ini sudah dipakai. Buat kode baru.",
  quota_exceeded: "Penyimpanan di server sinkronisasi sudah penuh.",
  rate_limited: "Terlalu banyak permintaan. Tunggu sebentar, lalu coba lagi.",
  recovery_phrase_required: "Masukkan frasa pemulihan untuk membuat cadangan.",
  relay_rollback: "Server sinkronisasi kehilangan sebagian data. Data di perangkat ini tetap aman.",
  storage_unavailable: "Penyimpanan browser penuh atau diblokir.",
  unauthorized: "Server menolak perangkat ini. Periksa alamat servernya.",
  unsupported: "Server sinkronisasi ini tidak mendukung fitur tersebut.",
};

const FALLBACK = "Terjadi kesalahan. Coba lagi.";

export const syncCodeMessage = (code: SyncErrorCode): string => MESSAGES[code] ?? FALLBACK;

export type SyncMessages = typeof MESSAGES;

/** `specific` holds wording that only makes sense in one form. */
export const syncErrorMessage = (error: unknown, specific: SyncMessages = {}): string =>
  error instanceof SyncError ? (specific[error.code] ?? syncCodeMessage(error.code)) : FALLBACK;
