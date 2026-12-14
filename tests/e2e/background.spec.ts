import { expect, test } from "@playwright/test";

import { openBook } from "./helpers";

// The fake AI answers at once, so a whole book is prepared in about a second: too fast to pause
// in the middle of. So the test starts paused, checks that nothing runs, and then lets it go.
test("paused, nothing is prepared in the background; resumed, the whole book is", async ({ page }) => {
  await openBook(page, "Book with contents");
  const saved = () =>
    page.evaluate(() => {
      const store = JSON.parse(localStorage.getItem("store") ?? "{}");
      return { pages: Object.keys(store.translations ?? {}).length, summaries: Object.keys(store.summaries ?? {}).length };
    });
  await page.keyboard.press("Meta+t");
  await page.waitForTimeout(1500);
  // Only what the reader is looking at: the page on screen and the next one. No summaries.
  const whilePaused = await saved();
  expect(whilePaused.summaries).toBe(0);
  expect(whilePaused.pages).toBeLessThanOrEqual(2);

  await page.getByTitle("AI による本の準備 (翻訳と要約)").click();
  await page.getByRole("button", { name: "再開する" }).click();
  // Every chapter summary, and the pages.
  await expect.poll(saved, { timeout: 20_000 }).toMatchObject({ summaries: 3 });
  await expect.poll(async () => (await saved()).pages, { timeout: 20_000 }).toBeGreaterThan(2);
});
