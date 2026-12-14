import { expect, test } from "@playwright/test";

import { openBook, selectText } from "./helpers";

test.beforeEach(async ({ page }) => {
  await openBook(page, "Book with contents", { "background-ai-paused": "true" });
  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await page.keyboard.press("Meta+j");
  await page.getByRole("combobox", { name: "AI モデル" }).waitFor();
});

test("explaining needs a selection, and answers stream in", async ({ page }) => {
  const explain = page.getByRole("button", { name: "わかりやすく説明" });
  await expect(explain).toBeDisabled();
  await selectText(page, /^Page 1$/);
  await expect(explain).toBeEnabled();
  // The summary button is about the chapter, with or without a selection.
  await expect(page.getByRole("button", { name: "この章を要約" })).toBeEnabled();
  await explain.click();
  await expect(page.getByText("テストの返事です。")).toBeVisible();
});

test("a chapter summary is saved and comes back at once", async ({ page }) => {
  await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "この章を要約" }).click();
  await expect(page.getByText("章の要約です。")).toBeVisible();
  await expect(page.getByText(/保存済み/)).toBeVisible();
  const calls = () => page.evaluate(() => (window as unknown as { calls: string[] }).calls.filter((c) => c === "save_summary").length);
  expect(await calls()).toBe(1);
  await page.getByRole("button", { name: "この章を要約" }).click();
  await expect(page.getByText(/保存済み/)).toHaveCount(2);
  expect(await calls()).toBe(1);
});
