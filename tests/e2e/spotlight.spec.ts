import { expect, test, type Page } from "@playwright/test";

import { expectHeaderControlsClear } from "./header";

const spotlight = (page: Page) => page.getByRole("dialog", { name: "Pencarian ayat" });
const input = (page: Page) => spotlight(page).getByRole("combobox");
const options = (page: Page) => spotlight(page).getByRole("option");

let problems: string[] = [];

test.beforeEach(({ page }) => {
  problems = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(String(error)));
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

async function openHome(page: Page) {
  await page.goto("/");
  await page
    .locator("main")
    .getByRole("link", { name: /jadwal sholat/i })
    .waitFor();
  const dismiss = page.getByRole("button", { name: "Tutup pengingat" });
  if (await dismiss.isVisible()) await dismiss.click();
}

async function search(page: Page, query: string) {
  await page.keyboard.press("Control+k");
  await input(page).fill(query);
}

for (const shortcut of ["Control+k", "Meta+k", "/"]) {
  test(`${shortcut} opens search and Escape returns focus`, async ({ page }) => {
    await openHome(page);
    const origin = page.getByRole("button", { name: "Aktifkan mode gelap" });
    await origin.focus();
    await page.keyboard.press(shortcut);
    await expect(input(page)).toBeFocused();
    await expect(spotlight(page).getByRole("group", { name: "Aksi Cepat" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(spotlight(page)).toBeHidden();
    await expect(origin).toBeFocused();
  });
}

test("Ctrl+K also closes, and reopening starts empty", async ({ page }) => {
  await openHome(page);
  await search(page, "yasin");
  await page.keyboard.press("Control+k");
  await expect(spotlight(page)).toBeHidden();
  await page.keyboard.press("Control+k");
  await expect(input(page)).toHaveValue("");
});

test("Tab stays inside the panel", async ({ page }) => {
  await openHome(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Tab");
  await expect(spotlight(page).getByRole("button", { name: "Tutup" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(input(page)).toBeFocused();
});

test("2:255 and a named ayah open that exact ayah", async ({ page }) => {
  await openHome(page);
  await search(page, "2:255");
  await expect(options(page)).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/surah\/2\/\?ayat=255$/);
  await expect(page.locator("#ayah-2-255")).toBeInViewport();

  await search(page, "Al-Baqarah 282");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/surah\/2\/\?ayat=282$/);
  await expect(page.locator("#ayah-2-282")).toBeInViewport();
});

test("jumping to the ayah already in the address returns to it", async ({ page }) => {
  await page.goto("/surah/2/?ayat=255");
  await expect(page.locator("#ayah-2-255")).toBeInViewport();
  await page.locator("#ayah-2-10").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await expect(page.locator("#ayah-2-255")).not.toBeInViewport();
  await search(page, "2:255");
  await page.keyboard.press("Enter");
  await expect(page.locator("#ayah-2-255")).toBeInViewport();
});

test("juz 30 opens the start of the juz", async ({ page }) => {
  await openHome(page);
  await search(page, "juz 30");
  await expect(options(page).first()).toContainText("Mulai dari An-Naba ayat 1");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/juz\/30\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Juz 30" })).toBeVisible();
});

test("an ayah that does not exist is explained", async ({ page }) => {
  await openHome(page);
  await search(page, "yasin 99");
  await expect(spotlight(page).getByText("Yaseen hanya sampai ayat 83.")).toBeVisible();
});

test("quick actions switch reading mode, theme and translation", async ({ page }) => {
  await page.goto("/surah/112/");
  await expect(page.locator("#ayah-112-1")).toBeVisible();

  await search(page, "terjemah");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Terjemahan disembunyikan")).toBeVisible();
  await expect(page.locator("#ayah-112-1").getByText("Kemenag RI")).toBeHidden();
  await page.reload();
  await expect(page.locator("#ayah-112-1")).toBeVisible();
  await search(page, "terjemah");
  await page.keyboard.press("Enter");
  await expect(page.locator("#ayah-112-1").getByText("Kemenag RI")).toBeVisible();

  await search(page, "gelap");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await search(page, "scroll");
  await page.keyboard.press("Enter");
  await expect(spotlight(page)).toBeHidden();
  await expect(page.getByText("1 / 4", { exact: true })).toBeVisible();
  await search(page, "mushaf");
  await page.keyboard.press("Enter");
  await expect(page.locator("#ayah-112-1")).toBeVisible();
});

test("a random ayah opens the reader", async ({ page }) => {
  await openHome(page);
  await search(page, "acak");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/surah\/\d+\/\?ayat=\d+$/);
});

test("sedekah opens its dialog, but is not offered while reading", async ({ page }) => {
  await openHome(page);
  const trigger = page.getByRole("button", { name: "Cari ayat atau surah" });
  await trigger.click();
  await input(page).fill("sedekah");
  await page.keyboard.press("Enter");
  const support = page.getByRole("dialog", { name: "Sedekah infrastruktur" });
  await expect(support).toBeVisible();
  // Search must not open, unreachable, underneath a modal dialog.
  await page.keyboard.press("Control+k");
  await expect(spotlight(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(support).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.goto("/surah/112/");
  await expect(page.locator("#ayah-112-1")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(options(page).first()).toBeVisible();
  await expect(options(page).filter({ hasText: "Sedekah" })).toHaveCount(0);
});

test("recent reading and bookmarks show before typing", async ({ page }) => {
  await page.goto("/surah/112/");
  await page.getByRole("button", { name: "Bookmark ayat ini" }).nth(1).click();
  await page.keyboard.press("Control+k");
  await expect(options(page).first()).toContainText("Lanjutkan membaca");
  await expect(
    spotlight(page).getByRole("group", { name: "Penanda" }).getByRole("option"),
  ).toContainText("Al-Ikhlaas 112:2");
});

for (const [width, height] of [
  [320, 640],
  [360, 740],
  [390, 844],
  [768, 1024],
  [1280, 800],
  [1440, 900],
] as const) {
  test(`fits a ${width}px viewport without moving the page`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openHome(page);
    await expectHeaderControlsClear(page);
    const trigger = page.getByRole("button", { name: "Cari ayat atau surah" });
    await expect(trigger.getByText("Ctrl K")).toBeVisible({ visible: width >= 640 });
    await page.evaluate(() => {
      const target = window as unknown as { cls: number };
      target.cls = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          target.cls += (entry as unknown as { value: number }).value;
        }
      }).observe({ type: "layout-shift" });
    });

    await trigger.click();
    for (const query of ["", "Allah", "2:255", "juz", "kahf", "z".repeat(200)]) {
      await input(page).fill(query);
      if (query === "Allah") {
        await expect(spotlight(page).getByRole("group", { name: "Ayat" })).toBeVisible();
      }
      const box = (await spotlight(page).boundingBox())!;
      expect(box.x, query).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, query).toBeLessThanOrEqual(width);
      expect(box.y + box.height, query).toBeLessThanOrEqual(height);
      const overflow = await page.evaluate(() => {
        const inner = [...document.querySelectorAll("[role=dialog], [role=dialog] *:not(input)")];
        return [document.documentElement, ...inner]
          .filter((el) => el.clientWidth > 1 && el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.className);
      });
      expect(overflow, query).toEqual([]);
      await expect(page.getByTestId("spotlight-footer")).toBeInViewport({ ratio: 1 });
    }
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    expect(await page.evaluate(() => (window as unknown as { cls: number }).cls)).toBe(0);
  });
}

test("the header shows the Apple shortcut on a Mac", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });
  });
  await openHome(page);
  const trigger = page.getByRole("button", { name: "Cari ayat atau surah" });
  await expect(trigger.getByText("⌘K")).toBeVisible();
  await expect(trigger.getByText("Ctrl K")).toBeHidden();
});
