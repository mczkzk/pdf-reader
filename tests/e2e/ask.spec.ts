import { expect, test, type Page } from "@playwright/test";

import { drag, openBook, pageNumber, settledBox } from "./helpers";

const opened = (page: Page) => page.evaluate(() => (window as unknown as { opened: string[] }).opened);
const copied = (page: Page) =>
  page.evaluate(() => (window as unknown as { copied: { text?: string; image?: { width: number; height: number } }[] }).copied);
const ask = (page: Page) => page.getByRole("region", { name: "外部の AI に聞く" });
const question = async (page: Page) => decodeURIComponent((await opened(page))[0].split("?q=")[1]);

test.beforeEach(async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("button", { name: "1 ページずつ" }).click();
});

test("one press sends the page on screen as a picture to ChatGPT, the default, with the question typed in", async ({ page }) => {
  await page.keyboard.press("ArrowRight");
  await expect(pageNumber(page)).toHaveValue("2");
  await page.keyboard.press("Meta+j");
  await expect(ask(page).getByRole("combobox", { name: "聞く相手" })).toHaveValue("chatgpt");
  await expect(ask(page).getByRole("button", { name: "このページ" })).toHaveAttribute("aria-pressed", "true");
  await ask(page).getByRole("button", { name: "解説" }).click();

  // The whole page, at the sharpness it is drawn with.
  const [picture] = await copied(page);
  expect(picture.image!.width).toBeGreaterThan(600);
  expect(picture.image!.height).toBeGreaterThan(picture.image!.width);
  expect((await opened(page))[0].startsWith("https://chatgpt.com/?q=")).toBe(true);
  const q = await question(page);
  expect(q).toContain("「Book with contents」の「Section 1.1」 (2 ページ)");
  expect(q).toContain("貼り付けた画像");
  expect(q).toContain("初心者にも分かるように");
  expect(q).not.toContain("このあとすぐ貼ります");
  await expect(ask(page).getByRole("status")).toContainText("質問文は入力済みです。⌘V で画像を貼って送信");
});

test("a framed part of the page is sent instead, until it is cleared", async ({ page }) => {
  // The capture tool opens the AI column by itself once something is framed.
  await page.keyboard.press("c");
  const box = await settledBox(page, page.locator("main canvas").first());
  await drag(page, { x: box.x + 80, y: box.y + 150 }, { x: box.x + 480, y: box.y + 350 });
  await expect(ask(page).getByRole("img", { name: "囲んだ範囲" })).toBeVisible();
  await expect(ask(page).getByRole("button", { name: "範囲を囲む" })).toHaveAttribute("aria-pressed", "true");
  await ask(page).getByRole("combobox", { name: "聞く相手" }).selectOption("claude");
  await ask(page).getByRole("button", { name: "図解" }).click();

  const [picture] = await copied(page);
  // Only the framed part: wider than tall here, unlike a whole page.
  expect(picture.image!.width).toBeGreaterThan(picture.image!.height);
  expect((await opened(page))[0].startsWith("https://claude.ai/new?q=")).toBe(true);
  expect(await question(page)).toContain("インタラクティブなビジュアル");
  // Framing is a one-off: the reader is back to selecting text.
  await expect(page.getByRole("button", { name: "選択 (文字を選んでコピー)" })).toHaveAttribute("aria-pressed", "true");

  await ask(page).getByRole("button", { name: "囲んだ範囲を外す" }).click();
  await expect(ask(page).getByRole("button", { name: "このページ" })).toHaveAttribute("aria-pressed", "true");
});

test("several pages go as text, from the page on screen onward", async ({ page }) => {
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Meta+j");
  await ask(page).getByRole("button", { name: "複数ページ" }).click();
  await expect(ask(page).getByRole("spinbutton", { name: "開始ページ" })).toHaveValue("2");
  await expect(ask(page).getByRole("spinbutton", { name: "終了ページ" })).toHaveValue("6");
  await ask(page).getByRole("spinbutton", { name: "終了ページ" }).fill("4");
  await ask(page).getByRole("button", { name: "要約" }).click();

  const [text] = await copied(page);
  expect(text.text).toContain("--- 2 ページ ---\nPage 2");
  expect(text.text).toContain("--- 4 ページ ---\nPage 4");
  expect(text.text).not.toContain("5 ページ");
  const q = await question(page);
  expect(q).toContain("下に貼り付ける本文 (2〜4 ページ)");
  await expect(ask(page).getByRole("status")).toContainText("⌘V で本文を貼って");
});

test("Gemini cannot take a question in the link, so the question is offered to copy", async ({ page }) => {
  await page.keyboard.press("Meta+j");
  await ask(page).getByRole("combobox", { name: "聞く相手" }).selectOption("gemini");
  await ask(page).getByRole("button", { name: "クイズ" }).click();
  expect(await opened(page)).toEqual(["https://gemini.google.com/app"]);
  await ask(page).getByRole("button", { name: "質問文をコピー (入っていないとき用)" }).click();
  const all = await copied(page);
  expect(all[0].image).toBeTruthy();
  expect(all[1].text).toContain("理解度を確かめる問題");
});
