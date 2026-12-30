import { expect, type Page } from "@playwright/test";

const CONTROLS = "header a, header button";

/**
 * Every visible header control is inside the viewport, at least 44px wide, clear
 * of the others, and receives the pointer at its centre and near all four edges.
 */
export async function expectHeaderControlsClear(page: Page, context = "") {
  const problems = await page.evaluate((selector) => {
    const viewport = document.documentElement.clientWidth;
    const controls = [...document.querySelectorAll<HTMLElement>(selector)]
      // The open settings panel and nav popover float below the bar.
      .filter((el) => !el.closest(".off-chrome") && el.checkVisibility())
      .map((el) => ({
        el,
        name: el.getAttribute("aria-label") ?? el.textContent!.trim(),
        box: el.getBoundingClientRect(),
      }));
    const found: string[] = [];
    if (controls.length < 4) found.push(`only ${controls.length} controls`);
    for (const [index, { el, name, box }] of controls.entries()) {
      if (box.left < 0 || box.right > viewport) found.push(`${name}: outside the viewport`);
      // The desktop search button is a deliberate 36px pill (fine pointers).
      const minHeight = viewport >= 640 && name.startsWith("Cari") ? 36 : 44;
      if (box.width < 44 || box.height < minHeight) {
        found.push(`${name}: ${box.width}x${box.height} target`);
      }
      const xs = [box.left + 2, box.left + box.width / 2, box.right - 2];
      const ys = [box.top + 2, box.top + box.height / 2, box.bottom - 2];
      for (const x of xs) {
        for (const y of ys) {
          if (!el.contains(document.elementFromPoint(x, y))) {
            found.push(`${name}: covered at ${Math.round(x)},${Math.round(y)}`);
          }
        }
      }
      for (const other of controls.slice(index + 1)) {
        if (
          box.left < other.box.right &&
          other.box.left < box.right &&
          box.top < other.box.bottom &&
          other.box.top < box.bottom
        ) {
          found.push(`${name} overlaps ${other.name}`);
        }
      }
    }
    return found;
  }, CONTROLS);
  expect(problems, context).toEqual([]);
}
