import { expect, test } from "@playwright/test";

// The next prayer, and the label of its row, depend on the clock: pin it.
test.use({ timezoneId: "Asia/Jakarta" });

/** A Tuesday, so the Friday reminder never covers the home page. */
const at = (time: string) => new Date(`2026-12-29T${time}:00+07:00`);

const HOURS = [
  { when: "after midnight", time: "00:22", next: "Subuh", marked: true },
  { when: "before Maghrib", time: "17:00", next: "Maghrib", marked: true },
  // Tomorrow's Subuh is next, so no row of today is marked.
  { when: "after Isya", time: "22:00", next: "Subuh", marked: false },
];

for (const { when, time, next, marked } of HOURS) {
  test(`sholat page computes a schedule ${when}`, async ({ page }) => {
    await page.clock.setFixedTime(at(time));
    await page.goto("/sholat/");
    await expect(page.getByRole("heading", { name: "Jadwal Sholat" })).toBeVisible();

    await page.getByLabel("Cari kota").fill("Jakarta");
    await page.getByRole("button", { name: /^Jakarta DKI/ }).click();

    await expect(page.getByRole("region", { name: "Waktu sholat berikutnya" })).toContainText(
      `Menuju ${next}`,
    );
    const rows = page.getByRole("region", { name: "Jadwal harian" }).getByRole("listitem");
    await expect(rows).toContainText([
      /Subuh.*\d{2}\.\d{2}/,
      /Terbit.*\d{2}\.\d{2}/,
      /Dzuhur.*\d{2}\.\d{2}/,
      /Ashar.*\d{2}\.\d{2}/,
      /Maghrib.*\d{2}\.\d{2}/,
      /Isya.*\d{2}\.\d{2}/,
    ]);
    const current = rows.filter({ hasText: "berikutnya" });
    if (marked) await expect(current).toContainText(next);
    else await expect(current).toHaveCount(0);

    await page.getByRole("tab", { name: "Bulanan" }).click();
    await expect(page.getByRole("region", { name: "Jadwal bulanan" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Isya" })).toBeVisible();
  });

  test(`picked location powers the home prayer widget ${when}`, async ({ page }) => {
    await page.clock.setFixedTime(at(time));
    await page.goto("/sholat/");
    await page.getByLabel("Cari kota").fill("Makassar");
    await page.getByRole("button", { name: /^Makassar/ }).click();

    await page.goto("/");
    const widget = page.getByRole("link", { name: /Buka jadwal sholat/ });
    await expect(widget).toContainText("Menuju");
    await expect(widget).toContainText("Makassar");
  });
}
