import { expect, test, type Page } from "@playwright/test";

import { drag, openBook, selectText, settledBox } from "./helpers";

const opened = (page: Page) => page.evaluate(() => (window as unknown as { opened: string[] }).opened);
const copied = (page: Page) =>
  page.evaluate(() => (window as unknown as { copied: { text?: string; image?: { width: number; height: number } }[] }).copied);
const ask = (page: Page) => page.getByRole("region", { name: "外部の AI に聞く" });

test.beforeEach(async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("button", { name: "1 ページずつ" }).click();
});

test("selected text goes to ChatGPT, the default, inside the link, with the book and the question", async ({ page }) => {
  await page.keyboard.press("Meta+j");
  await expect(ask(page).getByRole("button", { name: "解説" })).toBeDisabled();
  await expect(ask(page).getByRole("combobox", { name: "聞く相手" })).toHaveValue("chatgpt");
  await selectText(page, /^Page 1$/);
  await ask(page).getByRole("button", { name: "使われている所" }).click();

  const [url] = await opened(page);
  expect(url.startsWith("https://chatgpt.com/?q=")).toBe(true);
  const question = decodeURIComponent(url.split("?q=")[1]);
  expect(question).toContain("「Book with contents」");
  expect(question).toContain("「Chapter 1」");
  expect(question).toContain('"""\nPage 1\n"""');
  expect(question).toContain("どういうサービスやシステムで使われていますか");
  // Nothing is added about pictures: the reader pastes one before sending if they want.
  expect(question).not.toContain("画像");
  await expect(ask(page).getByRole("status")).toContainText("質問文は入力済みです");
});

test("a framed part of the page is copied as a picture and the service opens with the question typed in", async ({ page }) => {
  // The capture tool opens the AI column by itself once something is framed.
  await page.keyboard.press("c");
  const box = await settledBox(page, page.locator("main canvas").first());
  await drag(page, { x: box.x + 80, y: box.y + 150 }, { x: box.x + 480, y: box.y + 350 });
  await expect(ask(page).getByRole("img", { name: "囲んだ範囲" })).toBeVisible();
  await ask(page).getByRole("combobox", { name: "聞く相手" }).selectOption("claude");
  await ask(page).getByRole("button", { name: "動かして理解" }).click();

  const [picture] = await copied(page);
  expect(picture.image!.width).toBeGreaterThan(300);
  expect(picture.image!.height).toBeGreaterThan(150);
  const [url] = await opened(page);
  expect(url.startsWith("https://claude.ai/new?q=")).toBe(true);
  const question = decodeURIComponent(url.split("?q=")[1]);
  expect(question).toContain("貼り付けた画像");
  expect(question).toContain("インタラクティブなビジュアル");
  expect(question).not.toContain("このあとすぐ貼ります");
  await expect(ask(page).getByRole("status")).toContainText("⌘V で画像を貼って");
  // Framing is a one-off: the reader is back to selecting text.
  await expect(page.getByRole("button", { name: "選択 (文字を選んでコピー)" })).toHaveAttribute("aria-pressed", "true");
});

test("Gemini cannot take a question in the link, so the question is copied instead", async ({ page }) => {
  await page.keyboard.press("Meta+j");
  await ask(page).getByRole("combobox", { name: "聞く相手" }).selectOption("gemini");
  await selectText(page, /^Page 1$/);
  await ask(page).getByRole("button", { name: "理解度の問題" }).click();
  expect(await opened(page)).toEqual(["https://gemini.google.com/app"]);
  const [text] = await copied(page);
  expect(text.text).toContain("理解度を確かめる問題");
  expect(text.text).toContain("Page 1");
});
