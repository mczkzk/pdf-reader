import { expect, test } from "@playwright/test";

import { openBook } from "./helpers";

test("the book is prepared in the background, and pausing stops it", async ({ page }) => {
  await openBook(page, "Book with contents", { background: true });
  const saved = () =>
    page.evaluate(() => {
      const store = JSON.parse(localStorage.getItem("store") ?? "{}");
      return { pages: Object.keys(store.translations ?? {}).length, summaries: Object.keys(store.summaries ?? {}).length };
    });
  // Every chapter summary first, then pages.
  await expect.poll(saved, { timeout: 20_000 }).toMatchObject({ summaries: 3 });
  await expect.poll(async () => (await saved()).pages, { timeout: 20_000 }).toBeGreaterThan(2);

  await page.keyboard.press("Meta+t");
  await page.getByTitle("AI による本の準備 (翻訳と要約)").click();
  await page.getByRole("button", { name: "一時停止する" }).click();
  const paused = (await saved()).pages;
  await page.waitForTimeout(2000);
  // At most the job already running when pausing finishes.
  expect((await saved()).pages).toBeLessThanOrEqual(paused + 1);
});
