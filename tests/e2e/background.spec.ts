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

  // Said in words: the two bars alone were read as a button that would pause.
  await expect(page.getByTitle("この本の翻訳の進み具合")).toContainText("停止中");
  await page.getByTitle("この本の翻訳の進み具合").click();
  // Not "writing summaries" and "paused" at once.
  await expect(page.getByText("先に章の要約を作っています")).toHaveCount(0);
  await page.getByRole("button", { name: "再開する" }).click();
  await expect(page.getByTitle("この本の翻訳の進み具合")).not.toContainText("停止中");
  // Every chapter summary, and the pages.
  await expect.poll(saved, { timeout: 20_000 }).toMatchObject({ summaries: 3 });
  await expect.poll(async () => (await saved()).pages, { timeout: 20_000 }).toBeGreaterThan(2);
});

test("without a model the reader is told that, not that Ollama is not running, and it goes on once there is one", async ({ page }) => {
  let models: { name: string }[] = [];
  await page.route("**/api/tags", (route) => route.fulfill({ json: { models }, headers: { "Access-Control-Allow-Origin": "*" } }));
  await openBook(page, "Book with contents");
  await page.keyboard.press("Meta+t");
  const pane = page.locator("aside", { has: page.getByRole("separator", { name: "翻訳の幅を変える" }) });
  await expect(pane.getByText(/AI モデルが入っていません/)).toBeVisible();
  await expect(page.getByText(/Ollama が動いていません/)).toHaveCount(0);
  // A summary asked for says so too, rather than that it is being written.
  await page.getByRole("tab", { name: /目次/ }).click();
  const summary = page.getByRole("region", { name: "この章の要約" });
  await summary.getByRole("button", { name: "今作る" }).click();
  await expect(summary.getByText(/AI モデルが入っていません/)).toBeVisible();

  models = [{ name: "test-model:1b" }];
  await pane.getByRole("button", { name: "もう一度試す" }).click();
  await expect(pane.getByText("訳1。").first()).toBeVisible();
  await expect(summary.getByText(/章の要約です/)).toBeVisible();
});

test("with Ollama not running, the reader is told to start it", async ({ page }) => {
  await page.route("**/api/tags", (route) => route.abort());
  await openBook(page, "Book with contents");
  await page.keyboard.press("Meta+t");
  await expect(page.getByText("Ollama が動いていません。起動すると続きから再開します。")).toBeVisible();
});
