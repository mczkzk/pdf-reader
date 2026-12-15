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

test("a conversation is not carried over to another book", async ({ page }) => {
  await page.getByRole("textbox", { name: "質問" }).fill("このページは何について？");
  await page.getByRole("textbox", { name: "質問" }).press("Enter");
  await expect(page.getByText("テストの返事です。")).toBeVisible();

  await page.getByRole("button", { name: "Plain book", exact: true }).click();
  await expect(page.getByText("テストの返事です。")).toBeHidden();

  // The next question goes alone, without the pages of the book read before.
  await page.getByRole("textbox", { name: "質問" }).pressSequentially("これは？");
  await page.getByRole("textbox", { name: "質問" }).press("Enter");
  await expect(page.getByText("テストの返事です。")).toBeVisible();
  const sent = await (await page.request.get("http://127.0.0.1:11435/last-chat")).json();
  expect(sent.messages.filter((message: { role: string }) => message.role === "user")).toHaveLength(1);
});

test("a model that would run on a server elsewhere is not offered", async ({ page }) => {
  // The fake Ollama lists one first, as a signed-in Ollama does.
  const models = page.getByRole("combobox", { name: "AI モデル" }).locator("option");
  await expect(models).toHaveCount(1);
  await expect(models).not.toContainText("cloud");
});
