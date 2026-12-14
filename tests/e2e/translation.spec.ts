import { expect, test } from "@playwright/test";

import { highlighted, openBook, pageArea, pageNumber } from "./helpers";

const pane = (page: import("@playwright/test").Page) => page.locator("aside", { has: page.getByRole("separator", { name: "翻訳の幅を変える" }) });

test.beforeEach(async ({ page }) => {
  // Background work paused, so the tests see only what the reader asked for.
  await openBook(page, "Plain book", { "background-ai-paused": "true" });
});

test("each sentence is translated and pointing at either side marks the other", async ({ page }) => {
  await page.keyboard.press("Meta+t");
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
  // A heading and three paragraphs, with 1, 4, 2 and 1 sentences.
  const paragraphs = pane(page).locator("p.text-sm");
  await expect(paragraphs).toHaveCount(4);
  expect(await paragraphs.evaluateAll((ps) => ps.map((p) => p.querySelectorAll("span").length))).toEqual([1, 4, 2, 1]);

  // Translation to original.
  await paragraphs.nth(2).locator("span").first().hover();
  await expect.poll(() => highlighted(page, "translation-hover")).toEqual([expect.stringContaining("distributed caches")]);

  // Original to translation.
  const word = page.locator(".textLayer span", { hasText: "practice" }).first();
  await word.hover();
  await expect(paragraphs.nth(3).locator("span.bg-blue-500\\/20")).toHaveCount(1);
});

test("notes on hard English sit under their paragraph and mark the expression", async ({ page }) => {
  await page.keyboard.press("Meta+t");
  const note = pane(page).locator("dl[aria-label='英語の表現'] > div", { hasText: "open-ended" });
  await expect(note).toBeVisible({ timeout: 15_000 });
  // Right under the first body paragraph, not in a list at the top.
  const paragraph = await pane(page).locator("p.text-sm").nth(1).boundingBox();
  const noteBox = await note.boundingBox();
  expect(noteBox!.y).toBeGreaterThan(paragraph!.y + paragraph!.height - 1);
  expect(noteBox!.y - (paragraph!.y + paragraph!.height)).toBeLessThan(40);
  await note.hover();
  await expect.poll(() => highlighted(page, "translation-hover")).toEqual(["open-ended"]);
});

test("clicking a note does not move the reader to another page", async ({ page }) => {
  // The bug: in continuous scroll, the click centered the expression near the top of page 4,
  // which made page 3 the current page and switched the translation to it.
  await page.getByRole("button", { name: "縦に続けて" }).click();
  await pageNumber(page).fill("4");
  await pageNumber(page).press("Enter");
  await page.keyboard.press("Meta+t");
  const note = pane(page).locator("dl[aria-label='英語の表現'] > div", { hasText: "open-ended" });
  await expect(note).toBeVisible({ timeout: 15_000 });
  for (const scroll of [0, 600]) {
    // Once with the expression on screen, once scrolled away from it.
    await pageArea(page).evaluate((el, by) => el.scrollBy(0, by), scroll);
    await page.waitForTimeout(200);
    await note.click();
    await page.waitForTimeout(400);
    await expect(pageNumber(page)).toHaveValue("4");
    await expect(pane(page).getByText("4 ページ")).toBeVisible();
  }
});
