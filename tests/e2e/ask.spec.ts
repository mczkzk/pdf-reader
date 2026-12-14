import { expect, test, type Page } from "@playwright/test";

import { drag, openBook, pageNumber, settledBox } from "./helpers";

type Copied = { text?: string; image?: { width: number; height: number } };
const opened = (page: Page) => page.evaluate(() => (window as unknown as { opened: string[] }).opened);
const copied = (page: Page) => page.evaluate(() => (window as unknown as { copied: Copied[] }).copied);
const ask = (page: Page) => page.getByRole("region", { name: "外部の AI に聞く" });
const question = async (page: Page) => decodeURIComponent((await opened(page))[0].split("?q=")[1]);
const explain = (page: Page) => ask(page).getByRole("button", { name: "解説を頼む" });

test.beforeEach(async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("button", { name: "1 ページずつ" }).click();
});

test("one press sends the page on screen as a picture to ChatGPT, the default, asking for an explanation", async ({ page }) => {
  await page.keyboard.press("ArrowRight");
  await expect(pageNumber(page)).toHaveValue("2");
  await page.keyboard.press("Meta+j");
  await expect(ask(page).getByRole("combobox", { name: "聞く相手" })).toHaveValue("chatgpt");
  await expect(ask(page).getByRole("button", { name: "このページ" })).toHaveAttribute("aria-pressed", "true");
  await explain(page).click();

  // The whole page, at the sharpness it is drawn with.
  const [picture] = await copied(page);
  expect(picture.image!.width).toBeGreaterThan(600);
  expect(picture.image!.height).toBeGreaterThan(picture.image!.width);
  expect((await opened(page))[0].startsWith("https://chatgpt.com/?q=")).toBe(true);
  const q = await question(page);
  expect(q).toContain("「Book with contents」の「Section 1.1」 (2 ページ)");
  expect(q).toContain("初心者にも分かるように丁寧に解説");
  // Something to try out is asked for too, unless the reader turns it off.
  expect(q).toContain("インタラクティブなビジュアル");
  await expect(ask(page).getByRole("status")).toContainText("ChatGPT を開きました。⌘V で貼って送信");

  // The quiz comes after the explanation, in the same chat.
  await ask(page).getByRole("button", { name: "クイズを頼む文をコピー" }).click();
  const afterQuiz = await copied(page);
  expect(afterQuiz[afterQuiz.length - 1].text).toContain("理解度を確かめる問題");
});

test("the visual can be left out, and the choice is remembered", async ({ page }) => {
  await page.keyboard.press("Meta+j");
  await ask(page).getByRole("checkbox", { name: "ビジュアルも作る" }).uncheck();
  await explain(page).click();
  const q = await question(page);
  expect(q).toContain("丁寧に解説");
  expect(q).not.toContain("ビジュアル");

  await page.goto("/");
  await expect(ask(page).getByRole("checkbox", { name: "ビジュアルも作る" })).not.toBeChecked();
});

test("a framed part of the page is sent instead, until it is cleared", async ({ page }) => {
  // The capture tool opens the AI column by itself once something is framed.
  await page.keyboard.press("c");
  const box = await settledBox(page, page.locator("main canvas").first());
  await drag(page, { x: box.x + 80, y: box.y + 150 }, { x: box.x + 480, y: box.y + 350 });
  await expect(ask(page).getByRole("img", { name: "囲んだ範囲" })).toBeVisible();
  await expect(ask(page).getByRole("button", { name: "範囲を囲む" })).toHaveAttribute("aria-pressed", "true");
  await ask(page).getByRole("combobox", { name: "聞く相手" }).selectOption("claude");
  await explain(page).click();

  const [picture] = await copied(page);
  // Only the framed part: wider than tall here, unlike a whole page.
  expect(picture.image!.width).toBeGreaterThan(picture.image!.height);
  expect((await opened(page))[0].startsWith("https://claude.ai/new?q=")).toBe(true);
  // Framing is a one-off: the reader is back to selecting text.
  await expect(page.getByRole("button", { name: "選択 (文字を選んでコピー)" })).toHaveAttribute("aria-pressed", "true");

  await ask(page).getByRole("button", { name: "囲んだ範囲を外す" }).click();
  await expect(ask(page).getByRole("button", { name: "このページ" })).toHaveAttribute("aria-pressed", "true");
});

test("several pages go as one picture each, figures included, from the page on screen onward", async ({ page }) => {
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Meta+j");
  await ask(page).getByRole("button", { name: "複数ページ" }).click();
  await expect(ask(page).getByRole("spinbutton", { name: "開始ページ" })).toHaveValue("2");
  // Two pages by default: the one on screen and the next.
  await expect(ask(page).getByRole("spinbutton", { name: "終了ページ" })).toHaveValue("3");
  await ask(page).getByRole("spinbutton", { name: "終了ページ" }).fill("4");
  await explain(page).click();
  await expect(ask(page).getByRole("status")).toContainText("⌘V で貼って送信");

  // Three PNG files were saved and copied together (pages 2, 3 and 4), each a real picture.
  const pictures = await page.evaluate(() => (window as unknown as { copiedPictures: number[] }).copiedPictures);
  expect(pictures).toHaveLength(3);
  for (const bytes of pictures) expect(bytes).toBeGreaterThan(2000);
  expect(await question(page)).toContain("貼り付けた画像 (この本の 2〜4 ページ、順番どおり)");
});

test("Gemini cannot take a question in the link, so the question is copied along with the picture", async ({ page }) => {
  await page.keyboard.press("Meta+j");
  await ask(page).getByRole("combobox", { name: "聞く相手" }).selectOption("gemini");
  await explain(page).click();
  expect(await opened(page)).toEqual(["https://gemini.google.com/app"]);
  // One picture file and the question, in one copy.
  const sent = await page.evaluate(() => {
    const w = window as unknown as { copiedPictures: number[]; copiedWithText: string | null };
    return { pictures: w.copiedPictures.length, text: w.copiedWithText };
  });
  expect(sent.pictures).toBe(1);
  expect(sent.text).toContain("丁寧に解説");
  await expect(ask(page).getByRole("status")).toContainText("Gemini を開きました。⌘V で貼って送信");
  // And by itself, in case only the picture arrived.
  await ask(page).getByRole("button", { name: "質問文をコピー", exact: true }).click();
  const all = await copied(page);
  expect(all[all.length - 1].text).toContain("丁寧に解説");
});
