import { expect, test } from "@playwright/test";

import { openBook, selectText } from "./helpers";

test.beforeEach(async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await page.keyboard.press("Meta+j");
  await page.getByRole("combobox", { name: "AI モデル" }).waitFor();
});

test("a question about the page is answered by the AI on this Mac, as it is written", async ({ page }) => {
  await page.getByRole("textbox", { name: "質問" }).fill("このページは何について？");
  await page.getByRole("textbox", { name: "質問" }).press("Enter");
  await expect(page.getByText("テストの返事です。")).toBeVisible();
  // The chapter summary is offered whether or not text is selected.
  await selectText(page, /^Page 1$/);
  await expect(page.getByRole("button", { name: "この章を要約" })).toBeEnabled();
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

test("a question about a few selected words goes with the text around them", async ({ page }) => {
  await selectText(page, /^Page 1$/);
  await expect(page.getByText("選択中:")).toContainText("Page 1");
  await page.getByRole("button", { name: "何を指してる？" }).click();
  await expect(page.getByText("テストの返事です。")).toBeVisible();

  const sent = await (await page.request.get("http://127.0.0.1:11435/last-chat")).json();
  const message = sent.messages.at(-1).content as string;
  // The whole page, the selection marked in its surroundings, and the question.
  expect(message).toContain("The text of page 1:");
  expect(message).toContain("bottom of 1");
  expect(message).toContain("【Page 1】");
  expect(message).toContain("Question: 何を指してる？");
});
