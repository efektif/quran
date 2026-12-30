import { expect, test, type Page } from "@playwright/test";

import { expectHeaderControlsClear } from "./header";

async function dismissAlKahfIfShown(page: Page) {
  // The reminder only renders after store hydration; wait for the
  // hydration-gated prayer widget so the check below cannot race it.
  await page
    .locator("main")
    .getByRole("link", { name: /jadwal sholat/i })
    .waitFor();
  const dismiss = page.getByRole("button", { name: "Tutup pengingat" });
  if (await dismiss.isVisible().catch(() => false)) await dismiss.click();
}

test("home lists all 114 surahs and links into the reader", async ({ page }) => {
  await page.goto("/");
  await dismissAlKahfIfShown(page);

  await expect(page.getByRole("heading", { name: "Al-Quran", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Buka surah/ })).toHaveCount(114);

  await page.getByRole("link", { name: "Buka surah Al-Faatiha" }).click();
  await expect(page).toHaveURL(/\/surah\/1\//);
  await expect(page.getByRole("heading", { name: /1\. Al-Faatiha/ })).toBeVisible();
});

test("juz tab lists 30 juz and opens a juz page", async ({ page }) => {
  await page.goto("/");
  await dismissAlKahfIfShown(page);

  await page.getByRole("tab", { name: "Juz" }).click();
  await expect(page.getByRole("link", { name: /Buka juz/ })).toHaveCount(30);

  await page.getByRole("link", { name: /Buka juz 30/ }).click();
  await expect(page).toHaveURL(/\/juz\/30\//);
  await expect(page.getByRole("heading", { name: "Juz 30" })).toBeVisible();
  await expect(page.getByRole("region", { name: "An-Naas" })).toBeVisible();
});

test("surah 18 reader shows bismillah and the first ayah of Al-Kahf", async ({ page }) => {
  await page.goto("/surah/18/");

  await expect(page.getByRole("heading", { name: /18\. Al-Kahf/ })).toBeVisible();
  await expect(page.getByText("بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ")).toBeVisible();
  await expect(page.locator("article").first()).toContainText("ٱلْحَمْدُ");
});

test("reading a surah offers a resume card on the home page", async ({ page }) => {
  await page.goto("/surah/2/");
  // The reader records lastViewed in a mount effect; wait for the persisted
  // write instead of racing it with the next navigation (flaky on slow hosts).
  await page.waitForFunction(() => {
    try {
      const raw = localStorage.getItem("quran-store");
      if (!raw) return false;
      const parsed = JSON.parse(raw) as { state?: { lastViewed?: { surahNumber?: number } } };
      return parsed.state?.lastViewed?.surahNumber === 2;
    } catch {
      return false;
    }
  });
  await page.goto("/");
  await dismissAlKahfIfShown(page);

  const resume = page.getByRole("link", { name: /Lanjutkan membaca Al-Baqara/ });
  await expect(resume).toBeVisible();
  await resume.click();
  await expect(page).toHaveURL(/\/surah\/2\/\?ayat=\d+/);
});

test("changelog page lists the release history", async ({ page }) => {
  await page.goto("/changelog/");
  await expect(page.getByRole("heading", { name: "Changelog" })).toBeVisible();
  await expect(page.getByText("2026-07-24")).toBeVisible();
});

for (const width of [320, 360, 390, 768, 1440]) {
  for (const colorTheme of ["light", "dark"]) {
    test(`header controls never overlap at ${width}px in ${colorTheme} theme`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await page.goto("/bookmarks/");
      if (colorTheme === "dark") {
        await page.getByRole("button", { name: "Aktifkan mode gelap" }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      }
      // Bookmark is the longest label, so this is the widest state.
      await expect(page.getByRole("banner")).toBeVisible();
      await expectHeaderControlsClear(page);
      expect((await page.getByRole("banner").boundingBox())!.height).toBe(59);

      const nav = page.getByRole("navigation", { name: "Navigasi utama" });
      const trigger = nav.getByRole("button", { name: "Menu navigasi: Bookmark" });
      const current = nav.getByRole("link", { name: "Bookmark" });
      if (width >= 384) {
        await expect(trigger).toBeHidden();
        await expect(current).toHaveAttribute("aria-current", "page");
        return;
      }

      await expect(current).toBeHidden();
      await trigger.click();
      await expect(current).toHaveAttribute("aria-current", "page");
      for (const name of ["Surah", "Bookmark", "Sholat"]) {
        const link = nav.getByRole("link", { name });
        // Trial click runs Playwright's hit test without navigating.
        await link.click({ trial: true });
        const box = (await link.boundingBox())!;
        expect(box.height, name).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width, name).toBeLessThanOrEqual(width);
        expect(
          await link.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + 2);
            return el.contains(hit);
          }),
          name,
        ).toBe(true);
      }
    });
  }
}

test("the compact menu works from the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/bookmarks/");
  const nav = page.getByRole("navigation", { name: "Navigasi utama" });
  const trigger = nav.getByRole("button", { name: /Menu navigasi/ });
  const surah = nav.getByRole("link", { name: "Surah" });

  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveAttribute("aria-label", "Menu navigasi: Bookmark");
  await page.keyboard.press("Tab");
  await expect(surah).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(surah).toBeHidden();
  await expect(trigger).toBeFocused();

  // Tabbing past the last link closes the menu.
  await page.keyboard.press("Enter");
  for (let step = 0; step < 4; step++) await page.keyboard.press("Tab");
  await expect(surah).toBeHidden();

  await trigger.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/$/);
  await expect(surah).toBeHidden();
  await expect(nav.getByRole("button", { name: "Menu navigasi: Surah" })).toBeVisible();
});

test("search and settings stay one tap away on a 320px screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/sholat/");
  const menuLink = page.getByRole("navigation").getByRole("link", { name: "Surah" });
  const trigger = page.getByRole("button", { name: /Menu navigasi/ });

  await trigger.click();
  await page.getByRole("button", { name: "Pengaturan" }).click();
  await expect(menuLink).toBeHidden();
  await expect(page.getByRole("link", { name: "Khatam Planner" })).toBeVisible();

  // Pages without a nav entry still label the trigger.
  await page.getByRole("link", { name: "Khatam Planner" }).click();
  await expect(trigger).toHaveAccessibleName("Menu navigasi");

  await trigger.click();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Pencarian ayat" })).toBeVisible();
  await expect(menuLink).toBeHidden();
});
