import { expect, test, type Page } from "@playwright/test";

import { openBook } from "./helpers";

const left = (page: Page) => page.getByRole("tablist", { name: "左のパネル" });
const translation = (page: Page) => page.getByRole("separator", { name: "翻訳の幅を変える" });
const ai = (page: Page) => page.getByRole("separator", { name: "AIの幅を変える" });

test("the four columns open side by side, each from its own button", async ({ page }) => {
  await openBook(page, "Book with contents");
  await expect(left(page)).toBeVisible();
  await expect(translation(page)).toHaveCount(0);
  await expect(ai(page)).toHaveCount(0);

  await page.getByRole("button", { name: "翻訳", exact: true }).click();
  await page.getByRole("button", { name: "AI", exact: true }).click();
  await expect(left(page)).toBeVisible();
  await expect(translation(page)).toBeVisible();
  await expect(ai(page)).toBeVisible();

  // In reading order from the left: left pane, page, translation, AI.
  const x = async (locator: ReturnType<typeof left>) => (await locator.boundingBox())!.x;
  const pageX = await x(page.locator("main"));
  expect(await x(left(page))).toBeLessThan(pageX);
  expect(pageX).toBeLessThan(await x(translation(page)));
  expect(await x(translation(page))).toBeLessThan(await x(ai(page)));

  // Each button only closes its own column.
  await page.getByRole("button", { name: "AI", exact: true }).click();
  await expect(ai(page)).toHaveCount(0);
  await expect(translation(page)).toBeVisible();
  await page.getByRole("button", { name: "左のパネルを閉じる" }).first().click();
  await expect(left(page)).toHaveCount(0);
  await expect(translation(page)).toBeVisible();
});

test("keyboard shortcuts open and close each column, and the choice is remembered", async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.keyboard.press("Meta+t");
  await page.keyboard.press("Meta+j");
  await page.keyboard.press("Meta+\\");
  await expect(translation(page)).toBeVisible();
  await expect(ai(page)).toBeVisible();
  await expect(left(page)).toHaveCount(0);

  await page.goto("/");
  await expect(translation(page)).toBeVisible();
  await expect(ai(page)).toBeVisible();
  await expect(left(page)).toHaveCount(0);
});
