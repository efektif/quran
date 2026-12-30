import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("plan a khatam from the settings menu, record pages and keep it after reload", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Pengaturan" }).click();
  await page.getByRole("link", { name: "Khatam Planner" }).click();
  await expect(page.getByText("±21 halaman per hari")).toBeVisible();
  await page.getByRole("button", { name: "Mulai rencana" }).click();

  await expect(page.getByText("Sesuai target")).toBeVisible();
  await expect(page.getByText("0 dari 604 halaman · 0%")).toBeVisible();
  await page.getByRole("button", { name: "+1 halaman" }).click();
  await expect(page.getByText("1 dari 604 halaman · 0%")).toBeVisible();
  await page.getByRole("button", { name: "Catat bacaan hari ini" }).click();
  await expect(page.getByRole("button", { name: "Target hari ini selesai" })).toBeDisabled();
  await expect(page.getByText("21 dari 604 halaman · 3%")).toBeVisible();

  await page.reload();
  await expect(page.getByText("21 dari 604 halaman · 3%")).toBeVisible();

  // A smaller page number corrects a mistake.
  await page.getByLabel("Halaman terakhir dibaca").fill("10");
  await page.getByRole("button", { name: "Tandai" }).click();
  await expect(page.getByText("10 dari 604 halaman · 1%")).toBeVisible();

  await page.getByRole("button", { name: "Hapus rencana" }).click();
  await page.getByRole("button", { name: "Hapus", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mulai rencana" })).toBeVisible();
});

test("continue reading opens the next page and counts it only when opted in", async ({ page }) => {
  await page.goto("/khatam/");
  await page.getByRole("button", { name: "Mulai rencana" }).click();
  await page.getByLabel("Catat otomatis saat membaca").check();
  await page.getByRole("link", { name: /Lanjut baca/ }).click();
  await expect(page).toHaveURL(/\/surah\/1\/\?ayat=1$/);
  await expect(page.getByTestId("verse-list")).toHaveCount(0);

  // Read on from page 1 into page 2.
  await page.getByRole("link", { name: "Al-Baqara →" }).click();
  await expect(page).toHaveURL(/\/surah\/2\/$/);
  await page.getByRole("button", { name: "Pengaturan" }).click();
  await page.getByRole("link", { name: "Khatam Planner" }).click();
  await expect(page.getByText("1 dari 604 halaman · 0%")).toBeVisible();
});
