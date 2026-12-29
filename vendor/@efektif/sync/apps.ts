import { SyncError } from "./errors.ts";
import { literal } from "./json.ts";

/** Key domains. `suite` holds preferences shared by every app. */
export const SYNC_APPS = [
  "util",
  "quran",
  "apitul",
  "dbtul",
  "memorytul",
  "skrintul",
  "trafictul",
  "panel",
  "suite",
  "ngilu",
] as const;

export type SyncAppId = (typeof SYNC_APPS)[number];

export const isSyncAppId = literal(...SYNC_APPS);

/** Validated, de-duplicated and in a fixed order, so it can go into a MAC. */
export function normalizeApps(apps: readonly SyncAppId[]): SyncAppId[] {
  if (apps.length === 0 || !apps.every((app) => isSyncAppId(app))) {
    throw new SyncError("invalid_input", "Choose at least one known app.");
  }
  return SYNC_APPS.filter((app) => apps.includes(app));
}
