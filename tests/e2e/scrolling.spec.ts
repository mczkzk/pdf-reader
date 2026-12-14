import { expect, test } from "@playwright/test";

import { drag, openBook, pageArea, pageNumber } from "./helpers";

// In continuous scroll the current page is the one crossing a line near the top of the screen.
// Bringing a spot near the top of a page into view must not hand "current" to the page before.

test.beforeEach(async ({ page }) => {
  await openBook(page, "Book with contents", { "background-ai-paused": "true" });
});

test("stepping to a search match near the top of a page keeps that page current", async ({ page }) => {
  await page.getByRole("button", { name: "縦に続けて" }).click();
  await page.keyboard.press("Meta+f");
  await page.getByRole("searchbox", { name: "この本の中を検索" }).fill("Page 12");
  await expect(page.getByRole("list", { name: "検索結果" }).getByRole("listitem")).toHaveCount(1);
  await page.getByRole("searchbox", { name: "この本の中を検索" }).press("Enter");
  await page.waitForTimeout(500);
  await expect(pageNumber(page)).toHaveValue("12");
});

test("jumping to a mark near the top of a page keeps that page current", async ({ page }) => {
  // Draw a stroke at the very top of page 12.
  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await pageNumber(page).fill("12");
  await pageNumber(page).press("Enter");
  await expect(pageNumber(page)).toHaveValue("12");
  const box = (await page.locator("main canvas").first().boundingBox())!;
  await page.keyboard.press("p");
  await drag(page, { x: box.x + 100, y: box.y + 20 }, { x: box.x + 300, y: box.y + 30 });
  await page.keyboard.press("v");

  await page.getByRole("button", { name: "縦に続けて" }).click();
  await pageNumber(page).fill("30");
  await pageNumber(page).press("Enter");
  await page.getByRole("tab", { name: "ブックマーク・マーカー・付箋の一覧" }).click();
  await page.getByRole("list", { name: "注釈" }).getByRole("button").first().click();
  await page.waitForTimeout(500);
  await expect(pageNumber(page)).toHaveValue("12");
  // And the stroke is on screen.
  const stroke = (await page.locator('[data-page="12"] svg path').first().boundingBox())!;
  const view = (await pageArea(page).boundingBox())!;
  expect(stroke.y).toBeGreaterThanOrEqual(view.y);
  expect(stroke.y).toBeLessThan(view.y + view.height);
});

test("zooming at the very top of the book stays at the top", async ({ page }) => {
  await page.getByRole("button", { name: "縦に続けて" }).click();
  await pageArea(page).evaluate((el) => el.scrollTo(0, 0));
  await page.getByRole("combobox", { name: "表示の大きさ" }).selectOption("200");
  await page.waitForTimeout(300);
  expect(await pageArea(page).evaluate((el) => el.scrollTop)).toBe(0);
});

test("only the pages near the screen exist, wherever the reader is", async ({ page }) => {
  await page.getByRole("button", { name: "縦に続けて" }).click();
  for (const target of ["1", "20", "40"]) {
    await pageNumber(page).fill(target);
    await pageNumber(page).press("Enter");
    await expect(page.locator(`[data-page="${target}"] canvas`)).toBeVisible();
    // 40 pages in the book, but only a handful are created.
    expect(await page.locator("main [data-page]").count()).toBeLessThan(8);
  }
});
