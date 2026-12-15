import { expect, test, type Page } from "@playwright/test";

import { drag, openBook, pageNumber, settledBox } from "./helpers";

type Copied = { text?: string; image?: { width: number; height: number } };
const opened = (page: Page) => page.evaluate(() => (window as unknown as { opened: string[] }).opened);
const copied = (page: Page) => page.evaluate(() => (window as unknown as { copied: Copied[] }).copied);
const ask = (page: Page) => page.getByRole("region", { name: "外部の AI に聞く" });
// Asking waits for the page to be drawn first, so the service opens a moment after the press.
const question = async (page: Page) => {
  await expect.poll(async () => (await opened(page)).length).toBeGreaterThan(0);
  return decodeURIComponent((await opened(page))[0].split("?q=")[1]);
};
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
  await expect(ask(page).getByRole("status")).toContainText("質問文は入力済みです。⌘V で画像を貼って送信");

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
  await expect(ask(page).getByRole("img", { name: "囲んだ範囲 1 (1 ページ)" })).toBeVisible();
  await expect(ask(page).getByRole("button", { name: "範囲を囲む" })).toHaveAttribute("aria-pressed", "true");
  await ask(page).getByRole("combobox", { name: "聞く相手" }).selectOption("claude");
  await explain(page).click();

  const [picture] = await copied(page);
  // Only the framed part: wider than tall here, unlike a whole page.
  expect(picture.image!.width).toBeGreaterThan(picture.image!.height);
  expect((await opened(page))[0].startsWith("https://claude.ai/new?q=")).toBe(true);
  // Framing is a one-off: the reader is back to selecting text.
  await expect(page.getByRole("button", { name: "選択 (文字を選んでコピー)" })).toHaveAttribute("aria-pressed", "true");

  await ask(page).getByRole("button", { name: "囲んだ範囲 1 を外す" }).click();
  await expect(ask(page).getByRole("button", { name: "このページ" })).toHaveAttribute("aria-pressed", "true");
});

test("the button to frame a part shows it was pressed and says what to do next, also coming from several pages", async ({ page }) => {
  await page.keyboard.press("Meta+j");
  await ask(page).getByRole("button", { name: "複数ページ" }).click();
  await ask(page).getByRole("button", { name: "範囲を囲む" }).click();
  await expect(ask(page).getByRole("button", { name: "範囲を囲む" })).toHaveAttribute("aria-pressed", "true");
  await expect(ask(page).getByRole("button", { name: "複数ページ" })).toHaveAttribute("aria-pressed", "false");
  await expect(ask(page).getByText("渡したい部分をドラッグして囲んでください")).toBeVisible();
  // Said on the page too, where the dragging happens.
  const onThePage = page.locator("main").getByRole("status").filter({ hasText: "ドラッグして囲んでください" });
  await expect(onThePage).toBeVisible();
  // Nothing is framed yet, so there is nothing to ask about.
  await expect(explain(page)).toBeDisabled();

  const box = await settledBox(page, page.locator("main canvas").first());
  await drag(page, { x: box.x + 80, y: box.y + 150 }, { x: box.x + 480, y: box.y + 350 });
  await expect(ask(page).getByRole("img", { name: "囲んだ範囲 1 (1 ページ)" })).toBeVisible();
  await expect(explain(page)).toBeEnabled();
  await expect(onThePage).toHaveCount(0);
});

test("framing ends when the whole page is chosen instead, or with Esc, and both sides say so", async ({ page }) => {
  await page.keyboard.press("Meta+j");
  const frame = ask(page).getByRole("button", { name: "範囲を囲む" });
  const onThePage = page.locator("main").getByRole("status").filter({ hasText: "ドラッグして囲んでください" });

  // The notice stayed on the page after "このページ", and dragging went on framing.
  await frame.click();
  await expect(onThePage).toBeVisible();
  await ask(page).getByRole("button", { name: "このページ" }).click();
  await expect(onThePage).toHaveCount(0);
  await expect(frame).toHaveAttribute("aria-pressed", "false");
  await expect(explain(page)).toBeEnabled();
  const box = await settledBox(page, page.locator("main canvas").first());
  await drag(page, { x: box.x + 80, y: box.y + 150 }, { x: box.x + 480, y: box.y + 350 });
  await expect(ask(page).getByRole("img", { name: /囲んだ範囲/ })).toHaveCount(0);

  await frame.click();
  await ask(page).getByRole("button", { name: "複数ページ" }).click();
  await expect(onThePage).toHaveCount(0);

  // Put down on the page with Esc, the button in the AI column is no longer pressed either.
  await frame.click();
  await expect(frame).toHaveAttribute("aria-pressed", "true");
  await page.locator("main").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("Escape");
  await expect(onThePage).toHaveCount(0);
  await expect(frame).toHaveAttribute("aria-pressed", "false");
  // Taken up with its key, the button shows it.
  await page.keyboard.press("c");
  await expect(frame).toHaveAttribute("aria-pressed", "true");
  await expect(onThePage).toBeVisible();
});

test("several framed parts, also of one page, go together as one picture each", async ({ page }) => {
  const box = await settledBox(page, page.locator("main canvas").first());
  await page.keyboard.press("c");
  await drag(page, { x: box.x + 80, y: box.y + 150 }, { x: box.x + 480, y: box.y + 250 });
  const parts = ask(page).getByRole("list", { name: "囲んだ範囲" }).getByRole("img");
  await expect(parts).toHaveCount(1);
  // The next one is added to the first, not put in its place: with the button here, or key C.
  await ask(page).getByRole("button", { name: "もう 1 か所囲む" }).click();
  await drag(page, { x: box.x + 80, y: box.y + 300 }, { x: box.x + 480, y: box.y + 400 });
  await expect(parts).toHaveCount(2);
  await page.keyboard.press("c");
  await drag(page, { x: box.x + 80, y: box.y + 420 }, { x: box.x + 300, y: box.y + 470 });
  await expect(parts).toHaveCount(3);
  await expect(ask(page).getByText("3 か所を、3 枚の画像で渡します")).toBeVisible();

  // One can be let go on its own.
  await ask(page).getByRole("button", { name: "囲んだ範囲 2 を外す" }).click();
  await expect(parts).toHaveCount(2);
  await explain(page).click();
  await expect(ask(page).getByRole("status")).toContainText("⌘V で画像を貼って送信");
  const pictures = await page.evaluate(() => (window as unknown as { copiedPictures: number[] }).copiedPictures);
  expect(pictures).toHaveLength(2);
  expect(await question(page)).toContain("貼り付けた 2 枚の画像 (この本の 1 ページの一部、順番どおり)");
});

test("several pages are picked by clicking their small pictures, and go as one picture each", async ({ page }) => {
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Meta+j");
  await ask(page).getByRole("button", { name: "複数ページ" }).click();
  const pick = (n: number) => ask(page).getByRole("list", { name: "渡すページ" }).getByRole("button", { name: `${n} ページ`, exact: true });
  // Two pages to start with: the one on screen and the next.
  await expect(pick(2)).toHaveAttribute("aria-pressed", "true");
  await expect(pick(3)).toHaveAttribute("aria-pressed", "true");
  await expect(pick(4)).toHaveAttribute("aria-pressed", "false");
  // Pages need not follow each other: one is let go, one further on is added.
  await pick(3).click();
  await pick(4).click();
  await pick(5).click();
  await expect(ask(page).getByText("2、4〜5 ページを、3 枚の画像で渡します")).toBeVisible();
  await explain(page).click();
  await expect(ask(page).getByRole("status")).toContainText("⌘V で画像を貼って送信");

  // Three PNG files were saved and copied together, each a real picture.
  const pictures = await page.evaluate(() => (window as unknown as { copiedPictures: number[] }).copiedPictures);
  expect(pictures).toHaveLength(3);
  for (const bytes of pictures) expect(bytes).toBeGreaterThan(2000);
  expect(await question(page)).toContain("貼り付けた画像 (この本の 2、4〜5 ページ、順番どおり)");

  // With Shift a whole run is picked, but never more than a chat takes at once.
  await pick(20).click({ modifiers: ["Shift"] });
  await expect(ask(page).getByRole("list", { name: "渡すページ" }).locator("[aria-pressed=true]")).toHaveCount(10);
  await expect(pick(30)).toBeDisabled();
  await ask(page).getByRole("button", { name: "選び直す" }).click();
  await expect(ask(page).getByText("2〜3 ページを、2 枚の画像で渡します")).toBeVisible();
});

test("Gemini cannot be given the question, so the reader is led through pasting twice", async ({ page }) => {
  await page.keyboard.press("Meta+j");
  await ask(page).getByRole("combobox", { name: "聞く相手" }).selectOption("gemini");
  await explain(page).click();
  expect(await opened(page)).toEqual(["https://gemini.google.com/app"]);
  // First the picture is on the clipboard...
  expect((await copied(page))[0].image).toBeTruthy();
  await expect(ask(page).getByRole("status").getByRole("listitem")).toHaveText([
    "⌘V で画像を貼る",
    "下の「質問文をコピー」を押す",
    "もう一度 ⌘V で質問文を貼って送信",
  ]);
  // ...then the question, with the button.
  await ask(page).getByRole("button", { name: "質問文をコピー", exact: true }).click();
  const all = await copied(page);
  expect(all[all.length - 1].text).toContain("丁寧に解説");
});
