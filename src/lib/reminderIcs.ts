import { SITE_URL } from "./site";

export type ReminderIcsResult =
  | { _tag: "Generated"; content: string }
  | { _tag: "InvalidTime" }
  | { _tag: "InvalidDate" };

const twoDigits = (value: number) => String(value).padStart(2, "0");

export function createReminderIcs(time: string, now: Date): ReminderIcsResult {
  if (time.length !== 5 || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return { _tag: "InvalidTime" };
  }
  if (!Number.isFinite(now.getTime())) return { _tag: "InvalidDate" };
  const day = new Date(now);
  const currentTime = `${twoDigits(day.getHours())}:${twoDigits(day.getMinutes())}`;
  if (time <= currentTime) day.setDate(day.getDate() + 1);
  const utcYear = now.getUTCFullYear();
  const localYear = day.getFullYear();
  if (!(utcYear >= 1 && utcYear <= 9999 && localYear >= 1 && localYear <= 9999)) {
    return { _tag: "InvalidDate" };
  }

  const date = `${String(localYear).padStart(4, "0")}${twoDigits(day.getMonth() + 1)}${twoDigits(day.getDate())}`;
  const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z";
  const hhmm = time.replace(":", "");
  const url = `${SITE_URL}/bookmarks/`;
  const title = "Murajaah Harian";
  // Floating local time keeps the chosen hour across changes of timezone or DST.
  const content = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Efektif//Quran//ID",
    "BEGIN:VEVENT",
    `UID:murajaah-${hhmm}@quran.efektif.app`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${date}T${hhmm}00`,
    "RRULE:FREQ=DAILY",
    `SUMMARY:${title}`,
    `DESCRIPTION:${url}`,
    `URL:${url}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:PT0S",
    `DESCRIPTION:${title}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  return { _tag: "Generated", content };
}
