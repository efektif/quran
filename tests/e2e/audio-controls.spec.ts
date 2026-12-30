import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

interface FakeAudio extends EventTarget {
  src: string;
  paused: boolean;
  playbackRate: number;
}

type MockWindow = Window & { mockAudio: FakeAudio[] };

/** Fake clock plus a silent Audio; a test ends each ayah itself. */
async function openPlayer(page: Page, ayah = 1) {
  await page.clock.install();
  await page.addInitScript(() => {
    const created: FakeAudio[] = [];
    class MockAudio extends EventTarget {
      paused = false;
      playbackRate = 1;
      defaultPlaybackRate = 1;
      constructor(public src: string) {
        super();
        created.push(this);
      }
      play() {
        queueMicrotask(() => this.dispatchEvent(new Event("playing")));
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    }
    Object.assign(window, { Audio: MockAudio, mockAudio: created });
  });
  await page.goto("/surah/1/");
  await play(page, ayah);
}

const play = (page: Page, ayah: number) =>
  page.getByRole("button", { name: `Dengar: Putar audio ayat ${ayah}`, exact: true }).click();

const rates = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as MockWindow).mockAudio.map((audio) => audio.playbackRate),
  );

const last = (page: Page) =>
  page.evaluate(() => {
    const all = (window as unknown as MockWindow).mockAudio;
    return { count: all.length, paused: all.at(-1)?.paused };
  });

const finishAyah = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as MockWindow).mockAudio.at(-1)?.dispatchEvent(new Event("ended"));
  });

const bar = (page: Page) => page.getByRole("region", { name: "Pemutar audio" });
const trigger = (page: Page) => bar(page).getByRole("button", { name: /dan timer tidur/ });
const menu = (page: Page) => page.getByRole("dialog", { name: "Kecepatan dan timer tidur" });

async function choose(page: Page, ...labels: string[]) {
  await trigger(page).click();
  for (const label of labels) await menu(page).getByText(label, { exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
}

async function startInfiniteMurajaah(page: Page) {
  await bar(page).getByRole("button", { name: "Murajaah: ulangi rentang ayat" }).click();
  const dialog = page.getByRole("dialog", { name: "Murajaah" });
  await dialog.getByLabel("Sampai ayat").selectOption("2");
  await dialog.getByLabel("Dari ayat").selectOption("1");
  await dialog.getByText("∞", { exact: true }).click();
  await dialog.getByRole("button", { name: "Mulai murajaah" }).click();
}

test("speed applies now, to every later ayah and loop, and survives a reload", async ({ page }) => {
  await openPlayer(page);
  await choose(page, "0.75×");
  expect(await rates(page)).toEqual([0.75]);
  await finishAyah(page);
  await expect(bar(page)).toContainText("Ayat 2");
  await startInfiniteMurajaah(page);
  for (let index = 0; index < 3; index += 1) await finishAyah(page);
  const all = await rates(page);
  expect(all.length).toBeGreaterThanOrEqual(6);
  expect(new Set(all)).toEqual(new Set([0.75]));

  await page.reload();
  await play(page, 3);
  expect(await rates(page)).toEqual([0.75]);
  await choose(page, "1.25×");
  expect(await rates(page)).toEqual([1.25]);
});

test("an expired timer stops mid-ayah and overrides Murajaah", async ({ page }) => {
  await openPlayer(page);
  await startInfiniteMurajaah(page);
  const height = (await bar(page).boundingBox())?.height;
  await choose(page, "15 mnt");
  await expect(trigger(page)).toBeFocused();
  await expect(trigger(page)).toContainText(/1(5:00|4:5\d)/);
  expect((await bar(page).boundingBox())?.height).toBe(height);

  await page.clock.fastForward("14:00");
  await finishAyah(page);
  await expect(bar(page)).toContainText("Ayat 1–2");
  await expect(trigger(page)).toContainText(/(1:00|0:\d\d)/);

  const before = (await last(page)).count;
  await page.clock.fastForward("01:00");
  await expect(bar(page)).toBeHidden();
  expect(await last(page)).toEqual({ count: before, paused: true });

  await play(page, 1);
  await expect(trigger(page)).toHaveAccessibleName("Kecepatan 1× dan timer tidur");
});

test("a late timeout still cannot loop past the deadline", async ({ page }) => {
  await openPlayer(page);
  await startInfiniteMurajaah(page);
  await choose(page, "30 mnt");
  const before = (await last(page)).count;
  // Moves the wall clock without running timers, like a throttled tab.
  await page.clock.setSystemTime(await page.evaluate(() => Date.now() + 31 * 60_000));
  await finishAyah(page);
  await expect(bar(page)).toBeHidden();
  expect((await last(page)).count).toBe(before);
});

test("Akhir ayat lets the ayah finish, then stops", async ({ page }) => {
  await openPlayer(page);
  await startInfiniteMurajaah(page);
  await choose(page, "Akhir ayat");
  await expect(trigger(page)).toContainText("Akhir");
  const before = await last(page);
  expect(before.paused).toBe(false);
  await finishAyah(page);
  await expect(bar(page)).toBeHidden();
  expect((await last(page)).count).toBe(before.count);
});

test("closing the player clears the timer", async ({ page }) => {
  await openPlayer(page);
  await choose(page, "15 mnt");
  await page.getByRole("button", { name: "Tutup pemutar" }).click();
  await play(page, 1);
  await page.clock.fastForward("16:00");
  await expect(bar(page)).toBeVisible();
  await expect(trigger(page)).toHaveAccessibleName("Kecepatan 1× dan timer tidur");
});

test("fits a 320px dark screen with reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const state = { state: { theme: "dark" }, version: 0 };
    localStorage.setItem("quran-store", JSON.stringify(state));
  });
  await openPlayer(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  const fits = () =>
    bar(page).evaluate((region) => {
      const row = region.firstElementChild as HTMLElement;
      const controls = [...row.children].map((child) => child.getBoundingClientRect());
      const overlaps = controls.some((box, i) => i > 0 && box.left < controls[i - 1].right - 0.5);
      const text = row.firstElementChild as HTMLElement;
      const spills = [...text.querySelectorAll("p, label")].some(
        (node) => node.scrollWidth > text.clientWidth + 1,
      );
      return {
        height: row.offsetHeight,
        overlaps,
        spills,
        pageWidth: document.documentElement.scrollWidth,
      };
    });
  const fine = { height: 64, overlaps: false, spills: false, pageWidth: 320 };

  expect(await fits()).toEqual(fine);
  await choose(page, "1.25×", "60 mnt");
  expect(await fits()).toEqual(fine);
  await startInfiniteMurajaah(page);
  expect(await fits()).toEqual(fine);

  await trigger(page).click();
  const box = await menu(page).boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 320 && box.y >= 0).toBe(true);
  expect(await menu(page).evaluate((node) => getComputedStyle(node).transitionDuration)).toBe("0s");
  await page.screenshot({ path: "test-results/audio-320-dark.png" });
});
