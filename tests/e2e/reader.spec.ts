import { expect, test, type Page } from "@playwright/test";

import { expectHeaderControlsClear } from "./header";

async function seed(page: Page, state: Record<string, unknown>) {
  await page.addInitScript((value) => {
    if (!localStorage.getItem("quran-store")) {
      localStorage.setItem("quran-store", JSON.stringify({ state: value, version: 0 }));
    }
  }, state);
}

const lastViewedAyah = (page: Page) =>
  page.evaluate(
    () => JSON.parse(localStorage.getItem("quran-store") ?? "{}").state?.lastViewed?.ayahNumber,
  );

test("deep link opens the requested ayah in mushaf mode", async ({ page }) => {
  await page.goto("/surah/2/?ayat=255");
  await expect(page.locator("#ayah-2-255")).toBeInViewport();
  await expect(page.locator("#ayah-2-1")).not.toBeInViewport();
  await expect.poll(() => lastViewedAyah(page)).toBe(255);
});

test("deep link opens the requested ayah in scroll mode", async ({ page }) => {
  await seed(page, { readingMode: "pager" });
  await page.goto("/surah/2/?ayat=282");
  await expect(page.getByRole("region", { name: "Ayat 282", exact: true })).toBeInViewport();
  await expect(page.getByText("282 / 286", { exact: true })).toBeVisible();
});

for (const readingMode of ["mushaf", "pager"]) {
  test(`deep link never records another ayah first in ${readingMode} mode`, async ({ page }) => {
    await seed(page, { readingMode });
    await page.addInitScript(() => {
      const recorded: number[] = [];
      Object.assign(window, { recorded });
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "quran-store") {
          const ayah = JSON.parse(value).state?.lastViewed?.ayahNumber;
          if (ayah !== undefined) recorded.push(ayah);
        }
        setItem.call(this, key, value);
      };
    });
    await page.goto("/surah/2/?ayat=255");
    await expect.poll(() => lastViewedAyah(page)).toBe(255);
    await page.evaluate(() => document.fonts.ready);
    const recorded = await page.evaluate(
      () => (window as unknown as { recorded: number[] }).recorded,
    );
    expect(recorded[0]).toBe(255);
    expect(recorded).not.toContain(1);
  });
}

test("a search jump within the open surah moves to the new ayah", async ({ page }) => {
  await page.goto("/surah/2/?ayat=5");
  await expect(page.locator("#ayah-2-5")).toBeInViewport();
  await page.keyboard.press("/");
  await page.getByRole("combobox", { name: "Cari ayat" }).fill("2:255");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?ayat=255/);
  await expect(page.locator("#ayah-2-255")).toBeInViewport();
});

test("switching mode keeps the reading position", async ({ page }) => {
  await page.goto("/surah/18/?ayat=10");
  await expect(page.locator("#ayah-18-10")).toBeInViewport();
  await page.getByRole("button", { name: "Scroll", exact: true }).click();
  await expect(page.getByText("10 / 110", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Ayat 10", exact: true })).toBeInViewport();
});

test("mushaf scrolling records reading progress", async ({ page }) => {
  await page.goto("/surah/18/");
  await expect(page.locator("#ayah-18-1")).toBeVisible();
  await page.locator("#ayah-18-6").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await expect.poll(() => lastViewedAyah(page)).toBe(6);
});

test("J/K and arrows move between ayat, and single keys can be turned off", async ({ page }) => {
  await seed(page, { readingMode: "pager" });
  await page.goto("/surah/112/");
  await expect(page.getByText("1 / 4", { exact: true })).toBeVisible();
  await page.keyboard.press("j");
  await expect(page.getByText("2 / 4", { exact: true })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByText("3 / 4", { exact: true })).toBeVisible();
  await page.keyboard.press("k");
  await expect(page.getByText("2 / 4", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Pengaturan" }).click();
  await page.getByRole("checkbox", { name: "Pintasan satu tombol" }).uncheck();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Pengaturan" })).toBeFocused();
  await page.keyboard.press("/");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("arrow keys read through an ayah taller than the screen before leaving it", async ({
  page,
}) => {
  await seed(page, { readingMode: "pager" });
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/surah/2/?ayat=282");
  await expect(page.getByText("282 / 286", { exact: true })).toBeVisible();
  const list = page.getByTestId("verse-list");
  const before = await list.evaluate((el) => el.scrollTop);
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(before);
  await expect(page.getByText("282 / 286", { exact: true })).toBeVisible();
});

test("audio failure is reported with a retry", async ({ page }) => {
  await page.route("https://everyayah.com/**", (route) => route.abort());
  await page.goto("/surah/1/");
  await page.getByRole("button", { name: "Putar audio ayat 1" }).click();
  const player = page.getByRole("region", { name: "Pemutar audio" });
  await expect(player.getByRole("alert")).toContainText("gagal dimuat");
  await expect(player.getByRole("button", { name: "Coba lagi" })).toBeVisible();
});

test("removing a bookmark can be undone", async ({ page }) => {
  await seed(page, { bookmarks: [{ surah: 18, ayah: 3, createdAt: 1 }] });
  await page.goto("/bookmarks/");
  await page.getByRole("button", { name: "Hapus bookmark Al-Kahf ayat 3" }).click();
  await page.getByRole("button", { name: "Urungkan" }).click();
  await expect(page.getByRole("link", { name: "Buka Al-Kahf ayat 3" })).toBeVisible();
});

test("support dialog opens only on request and never on reading pages", async ({ page }) => {
  await page.goto("/sholat/");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const trigger = page.getByRole("button", { name: "Dukung infrastruktur" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Sedekah infrastruktur" });
  await expect(dialog.getByRole("link", { name: /Telegram/ })).toHaveAttribute(
    "rel",
    "noopener noreferrer",
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  for (const path of ["/surah/1/", "/juz/30/"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Dukung infrastruktur")).toHaveCount(0);
  }
});

test("no page scrolls sideways on a 320px screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ["/", "/surah/2/", "/juz/30/", "/bookmarks/", "/sholat/", "/changelog/"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, path).toBeLessThanOrEqual(320);
    // Overlapping buttons do not widen the page, so check the header itself.
    await expectHeaderControlsClear(page, path);
  }
});
