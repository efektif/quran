/**
 * Voluntary support links. Both are public URLs inlined at build time:
 * - NEXT_PUBLIC_SUPPORT_PITI_URL: a hosted piti.id payment page (QRIS / VA).
 *   Unset or invalid hides that option.
 * - NEXT_PUBLIC_SUPPORT_TELEGRAM_URL: manual confirmation chat.
 */
const DEFAULT_TELEGRAM_URL = "https://t.me/morizkay";

/** An https URL on `host` or a subdomain of it; anything else is null. */
export function trustedUrl(value: string | undefined, host: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    const trusted = url.hostname === host || url.hostname.endsWith(`.${host}`);
    return url.protocol === "https:" && trusted ? url.href : null;
  } catch {
    return null;
  }
}

export const SUPPORT_PITI_URL = trustedUrl(process.env.NEXT_PUBLIC_SUPPORT_PITI_URL, "piti.id");

export const SUPPORT_TELEGRAM_URL =
  trustedUrl(process.env.NEXT_PUBLIC_SUPPORT_TELEGRAM_URL, "t.me") ?? DEFAULT_TELEGRAM_URL;

/** Support never shows next to the ayat, so reading pages do not offer it. */
export function isSupportAvailable(pathname: string): boolean {
  return !pathname.startsWith("/surah/") && !pathname.startsWith("/juz/");
}

/** DOM event the SiteFooter listens for to open the support dialog. */
export const SUPPORT_OPEN_EVENT = "quran:open-support";

export function openSupportDialog(): void {
  window.dispatchEvent(new Event(SUPPORT_OPEN_EVENT));
}
