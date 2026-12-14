import { expect, test } from "@playwright/test";

import { pageNumber } from "./helpers";

const setDialog = (page: import("@playwright/test").Page, answers: { nextPick?: string; confirmAnswer?: boolean }) =>
  page.evaluate((a) => Object.assign(window, a), answers);

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("background-ai-paused", "true");
  });
  await page.goto("/");
});

test("a PDF picked in the dialog is added and opened", async ({ page }) => {
  await setDialog(page, { nextPick: "/books/New arrival.pdf" });
  await page.getByRole("button", { name: "PDF を追加…" }).click();
  await expect(page.getByRole("button", { name: "New arrival", exact: true })).toBeVisible();
  await expect(pageNumber(page)).toHaveValue("1");
});

test("a failure is explained in Japanese", async ({ page }) => {
  // Pointing the missing book at a file another entry already uses is refused.
  await page.getByRole("button", { name: "ファイルが見つかりません Moved book" }).click();
  await expect(page.getByText("「Moved book」のファイルが見つかりません。")).toBeVisible();
  await setDialog(page, { nextPick: "/books/plain.pdf" });
  await page.getByRole("button", { name: "ファイルの場所を指定…" }).click();
  await expect(page.getByRole("alert")).toContainText("すでに別の本としてライブラリにあります");
});

test("removing a book asks first, then takes it off the list", async ({ page }) => {
  await setDialog(page, { confirmAnswer: true });
  await page.getByRole("button", { name: "Plain book", exact: true }).hover();
  await page.getByRole("button", { name: "「Plain book」の操作" }).click();
  await page.getByRole("menuitem", { name: "ライブラリから削除…" }).click();
  await expect(page.getByRole("button", { name: "Plain book", exact: true })).toHaveCount(0);
});
