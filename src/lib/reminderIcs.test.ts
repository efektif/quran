import { describe, expect, test } from "vitest";

import { createReminderIcs } from "./reminderIcs";

describe("Murajaah calendar reminder", () => {
  test("generates a daily local-time calendar event with a display alarm and safe RFC 5545 fields", () => {
    const now = new Date(2026, 11, 31, 7, 0, 0);
    const result = createReminderIcs("09:15", now);
    if (result._tag !== "Generated") throw new Error("No calendar generated");
    const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z";
    expect(result.content.split("\r\n")).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Efektif//Quran//ID",
      "BEGIN:VEVENT",
      "UID:murajaah-0915@quran.efektif.app",
      `DTSTAMP:${stamp}`,
      "DTSTART:20261231T091500",
      "RRULE:FREQ=DAILY",
      "SUMMARY:Murajaah Harian",
      "DESCRIPTION:https://quran.efektif.app/bookmarks/",
      "URL:https://quran.efektif.app/bookmarks/",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:PT0S",
      "DESCRIPTION:Murajaah Harian",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ]);
    expect(result.content.split("\r\n").every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
    expect(now.getDate()).toBe(31);
  });

  test("starts tomorrow when today's time has passed, including midnight and year rollover", () => {
    const result = createReminderIcs("00:00", new Date(2026, 11, 31, 23, 59));
    expect(result).toMatchObject({
      _tag: "Generated",
      content: expect.stringContaining("DTSTART:20270101T000000\r\n"),
    });
  });

  test.each(["", "9:15", "09:7", "24:00", "23:60", "19:00\n", "09:01\r\nURL:https://evil.example"])(
    "rejects invalid or injectable time %j",
    (time) => {
      expect(createReminderIcs(time, new Date(2026, 11, 31))).toEqual({ _tag: "InvalidTime" });
    },
  );

  test("rejects an invalid clock", () => {
    expect(createReminderIcs("19:00", new Date(NaN))).toEqual({ _tag: "InvalidDate" });
  });
});
