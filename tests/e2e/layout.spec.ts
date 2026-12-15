import { expect, test, type Page } from "@playwright/test";

import { openBook } from "./helpers";

const left = (page: Page) => page.getByRole("tablist", { name: "左のパネル" });
const translation = (page: Page) => page.getByRole("separator", { name: "翻訳の幅を変える" });
const ai = (page: Page) => page.getByRole("separator", { name: "AIの幅を変える" });

test("the four columns open side by side, each from its own strip at the edge it opens on", async ({ page }) => {
  await openBook(page, "Book with contents");
  await expect(left(page)).toBeVisible();
  await expect(translation(page)).toHaveCount(0);
  await expect(ai(page)).toHaveCount(0);

  // Closed columns wait as strips at the right edge, translation before AI.
  const stripX = async (name: string) => (await page.getByRole("button", { name }).boundingBox())!.x;
  expect(await stripX("翻訳を開く")).toBeLessThan(await stripX("AIを開く"));
  expect(await stripX("翻訳を開く")).toBeGreaterThan((await page.locator("main").boundingBox())!.x);
  await page.getByRole("button", { name: "翻訳を開く" }).click();
  await page.getByRole("button", { name: "AIを開く" }).click();
  await expect(left(page)).toBeVisible();
  await expect(translation(page)).toBeVisible();
  await expect(ai(page)).toBeVisible();

  // In reading order from the left: left pane, page, translation, AI.
  const x = async (locator: ReturnType<typeof left>) => (await locator.boundingBox())!.x;
  const pageX = await x(page.locator("main"));
  expect(await x(left(page))).toBeLessThan(pageX);
  expect(pageX).toBeLessThan(await x(translation(page)));
  expect(await x(translation(page))).toBeLessThan(await x(ai(page)));

  // Each column folds by itself, back to its strip.
  await page.getByRole("button", { name: "AIを閉じる" }).click();
  await expect(ai(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "AIを開く" })).toBeVisible();
  await expect(translation(page)).toBeVisible();
  await page.getByRole("button", { name: "左のパネルを閉じる" }).click();
  await expect(left(page)).toHaveCount(0);
  await expect(translation(page)).toBeVisible();
  // Folded, the left pane is a column of its tabs' icons: one press opens it on that tab.
  await page.getByRole("button", { name: "目次を開く" }).click();
  await expect(left(page).getByRole("tab", { name: "目次" })).toHaveAttribute("aria-selected", "true");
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

test("page thumbnails sit side by side, more of them in a wider pane", async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("tab", { name: "ページ一覧 (サムネイル)" }).click();
  const thumb = (n: number) => page.getByRole("list", { name: "ページ一覧" }).getByRole("button", { name: `${n} ページ`, exact: true });
  const box = async (n: number) => (await thumb(n).boundingBox())!;
  // Two in a row at the pane's usual width.
  expect((await box(2)).y).toBe((await box(1)).y);
  expect((await box(3)).y).toBeGreaterThan((await box(1)).y);

  // Dragged wider, the third joins the first row.
  const handle = (await page.getByRole("separator", { name: "左のパネルの幅を変える" }).boundingBox())!;
  await page.mouse.move(handle.x + 2, handle.y + 200);
  await page.mouse.down();
  await page.mouse.move(handle.x + 200, handle.y + 200, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await box(3)).y).toBe((await box(1)).y);
});

test("in a narrow window the columns give way, so the page keeps some room", async ({ page }) => {
  // The smallest size the app's window can be given.
  await page.setViewportSize({ width: 800, height: 600 });
  await openBook(page, "Book with contents");
  await page.keyboard.press("Meta+t");
  await page.keyboard.press("Meta+j");
  await expect(ai(page)).toBeVisible();

  await expect.poll(async () => (await page.locator("main").boundingBox())!.width).toBeGreaterThanOrEqual(280);
  // Nothing is pushed out of the window: the AI column's close button is still in it.
  await expect
    .poll(async () => {
      const close = (await page.getByRole("button", { name: "AIを閉じる" }).boundingBox())!;
      return close.x + close.width;
    })
    .toBeLessThanOrEqual(800);
});

test("with every column open the page stays wide enough to read, and its toolbar stays on one row", async ({ page }) => {
  // The size the app's window opens at.
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBook(page, "Book with contents");
  const toolbarHeight = async () => (await page.getByRole("group", { name: "ページの並べ方" }).locator("xpath=../..").boundingBox())!.height;
  const oneRow = await toolbarHeight();
  await page.keyboard.press("Meta+t");
  await page.keyboard.press("Meta+j");
  await expect(ai(page)).toBeVisible();
  await page.waitForTimeout(400);

  // The side columns were squeezing the page to a quarter of the window, the text on it too
  // small to read, and its toolbar broke into three rows, so every button changed place.
  expect((await page.locator("main").boundingBox())!.width).toBeGreaterThanOrEqual(690);
  expect(await toolbarHeight()).toBe(oneRow);
  // The columns that gave way are still wide enough to use.
  for (const column of [translation(page), ai(page)]) {
    expect((await column.locator("xpath=ancestor::aside").boundingBox())!.width).toBeGreaterThanOrEqual(220);
  }
});

// In both windows the page is already down to the width it keeps, more so in the narrower one.
for (const windowWidth of [1600, 1280]) test(`a column dragged wider stops where the page has no more room to give (window ${windowWidth})`, async ({ page }) => {
  await page.setViewportSize({ width: windowWidth, height: 720 });
  await openBook(page, "Book with contents");
  await page.keyboard.press("Meta+t");
  await page.keyboard.press("Meta+j");
  await expect(ai(page)).toBeVisible();
  const width = async (locator: ReturnType<typeof ai>) => (await locator.locator("xpath=ancestor::aside").boundingBox())!.width;
  // Once the columns have finished sliding open (they take 200 ms).
  await page.waitForTimeout(400);
  const translationBefore = await width(translation(page));

  const handle = (await ai(page).boundingBox())!;
  await page.mouse.move(handle.x + 2, handle.y + 200);
  await page.mouse.down();
  await page.mouse.move(handle.x - 900, handle.y + 200, { steps: 5 });

  // Still held: the column's far edge has not left the window, and its neighbor kept its width.
  const close = (await page.getByRole("button", { name: "AIを閉じる" }).boundingBox())!;
  expect(close.x + close.width).toBeLessThanOrEqual(windowWidth);
  if (windowWidth === 1600) expect(await width(translation(page))).toBeCloseTo(translationBefore, 0);
  expect((await page.locator("main").boundingBox())!.width).toBeGreaterThanOrEqual(280);
  await page.mouse.up();
});

test("a column follows the pointer at once while its edge is dragged, with no gap beside its content", async ({ page }) => {
  // Wide enough for the page and both open columns at their own widths.
  await page.setViewportSize({ width: 1600, height: 720 });
  await openBook(page, "Book with contents");
  await page.keyboard.press("Meta+t");
  await expect(translation(page)).toBeVisible();
  // Once the column has finished sliding open (it takes 200 ms).
  await page.waitForTimeout(400);
  const pane = translation(page).locator("xpath=ancestor::aside");
  const before = (await pane.boundingBox())!.width;

  const handle = (await translation(page).boundingBox())!;
  await page.mouse.move(handle.x + 2, handle.y + 200);
  await page.mouse.down();
  await page.mouse.move(handle.x + 152, handle.y + 200);
  // Read in the same moment: a pane still sliding toward its new width would be in between.
  const [paneWidth, contentWidth] = await pane.evaluate((aside) => [
    aside.getBoundingClientRect().width,
    aside.firstElementChild!.getBoundingClientRect().width,
  ]);
  await page.mouse.up();
  expect(paneWidth).toBeCloseTo(before - 150, 0);
  // The content fills the pane, all but the line at its edge.
  expect(paneWidth - contentWidth).toBeLessThanOrEqual(1);
  expect(paneWidth - contentWidth).toBeGreaterThanOrEqual(0);
});
