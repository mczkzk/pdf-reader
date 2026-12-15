import { expect, test } from "@playwright/test";

import { highlighted, openBook, pageArea, pageNumber, selectText } from "./helpers";

test("turning pages, jumping to a page and reopening where the reader left off", async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await page.keyboard.press("ArrowRight");
  await expect(pageNumber(page)).toHaveValue("2");
  await pageNumber(page).fill("12");
  await pageNumber(page).press("Enter");
  await expect(pageNumber(page)).toHaveValue("12");

  // Wait for the position to be saved, then come back as after restarting the app.
  await page.waitForFunction(() => (window as unknown as { calls: string[] }).calls.includes("save_reading_progress"));
  await page.waitForTimeout(800);
  await page.goto("/");
  await expect(pageNumber(page)).toHaveValue("12");
});

test("the table of contents and links inside the PDF lead to their pages", async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("tab", { name: "目次" }).click();
  await page.getByRole("tree", { name: "目次" }).getByRole("button", { name: /Chapter 3 by name/ }).click();
  await expect(pageNumber(page)).toHaveValue("30");

  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await pageNumber(page).fill("2");
  await pageNumber(page).press("Enter");
  await page.getByRole("button", { name: "5 ページへ移動" }).click();
  await expect(pageNumber(page)).toHaveValue("5");
});

test("after a jump the reader can go back to where they were, and forward again", async ({ page }) => {
  await openBook(page, "Book with contents");
  const back = (n: number) => page.getByRole("button", { name: `${n} ページに戻る` });
  const forward = (n: number) => page.getByRole("button", { name: `${n} ページに進む` });
  await page.getByRole("button", { name: "1 ページずつ" }).click();

  // Turning pages leaves nothing to go back to.
  await page.getByRole("button", { name: "次のページ" }).click();
  await expect(pageNumber(page)).toHaveValue("2");
  await expect(page.getByRole("button", { name: /ページに戻る/ })).toHaveCount(0);

  // A link, then the contents: two places left behind.
  await page.getByRole("button", { name: "5 ページへ移動" }).click();
  await expect(back(2)).toBeVisible();
  await page.getByRole("tab", { name: "目次" }).click();
  await page.getByRole("tree", { name: "目次" }).getByRole("button", { name: /Chapter 3 by name/ }).click();
  await expect(pageNumber(page)).toHaveValue("30");

  await back(5).click();
  await expect(pageNumber(page)).toHaveValue("5");
  await expect(forward(30)).toBeVisible();
  await page.locator("main").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("Meta+[");
  await expect(pageNumber(page)).toHaveValue("2");
  await expect(page.getByRole("button", { name: /ページに戻る/ })).toHaveCount(0);
  await page.keyboard.press("Meta+]");
  await expect(pageNumber(page)).toHaveValue("5");

  // Reading on from where the jump landed, the offer leaves the screen; the key still works.
  await page.getByRole("button", { name: "次のページ" }).click();
  await page.getByRole("button", { name: "次のページ" }).click();
  await expect(pageNumber(page)).toHaveValue("7");
  await expect(back(2)).toHaveCount(0);
  await page.keyboard.press("Meta+[");
  await expect(pageNumber(page)).toHaveValue("2");
});

test("a book whose printed page numbers differ from the PDF's shows them and can be opened by them", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => (localStorage.clear(), localStorage.setItem("background-ai-paused", "true")));
  await page.goto("/");
  await page.evaluate(() => Object.assign(window, { nextPick: "/books/printed-numbers.pdf" }));
  await page.getByRole("button", { name: "PDF を追加…" }).click();
  const printed = page.getByRole("textbox", { name: "本に印刷されたページ番号" });
  await expect(printed).toHaveValue("i");

  // "See p. 12" in the index: the twelfth page of the text, which is the PDF's sixteenth.
  await printed.fill("12");
  await printed.press("Enter");
  await expect(pageNumber(page)).toHaveValue("16");
  await expect(printed).toHaveValue("12");
  // Front matter by its Roman number, however it is typed.
  await printed.fill("III");
  await printed.press("Enter");
  await expect(pageNumber(page)).toHaveValue("3");
  // It was a jump like any other.
  await expect(page.getByRole("button", { name: "16 ページに戻る" })).toBeVisible();

  // A number no page carries is said to be missing, and the reader stays where they are.
  await printed.fill("900");
  await printed.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "その番号のページはありません" })).toBeVisible();
  await expect(pageNumber(page)).toHaveValue("3");
});

test("a book numbered like its PDF has no second page number", async ({ page }) => {
  await openBook(page, "Plain book");
  await expect(page.getByRole("textbox", { name: "本に印刷されたページ番号" })).toHaveCount(0);
});

test("two pages side by side like an open book: the cover alone, then pairs, turned two at a time", async ({ page }) => {
  await openBook(page, "Book with contents");
  const shown = () => page.locator("main [data-page]").evaluateAll((els) => els.map((el) => Number((el as HTMLElement).dataset.page)));
  const box = async (n: number) => (await page.locator(`main [data-page="${n}"]`).boundingBox())!;
  await page.getByRole("button", { name: "見開き (2 ページ並べて)" }).click();

  // The cover alone, on the right half, as large as the pages after it.
  expect(await shown()).toEqual([1]);
  await expect(page.getByRole("button", { name: "前のページ" })).toBeDisabled();
  const cover = await box(1);
  await page.getByRole("button", { name: "次のページ" }).click();
  expect(await shown()).toEqual([2, 3]);
  await expect(pageNumber(page)).toHaveValue("2");
  const [left, right] = [await box(2), await box(3)];
  expect(right.x).toBeCloseTo(left.x + left.width, 0);
  expect(right.y).toBeCloseTo(left.y, 0);

  // Two pages at a time, by button and by key.
  await page.getByRole("button", { name: "次のページ" }).click();
  expect(await shown()).toEqual([4, 5]);
  // (Pages 4 and 5 are upright like the cover; page 3 lies on its side.)
  expect(cover.width).toBeCloseTo((await box(5)).width, 0);
  expect(cover.x).toBeCloseTo((await box(5)).x, 0);
  await page.locator("main").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("ArrowLeft");
  expect(await shown()).toEqual([2, 3]);
  await expect(pageNumber(page)).toHaveValue("3");

  // A jump to a right-hand page opens the pair it is in. The page the reader touches is the
  // one the rest of the app follows.
  await pageNumber(page).fill("31");
  await pageNumber(page).press("Enter");
  expect(await shown()).toEqual([30, 31]);
  await page.locator('main [data-page="30"] .textLayer').click({ position: { x: 5, y: 5 } });
  await expect(pageNumber(page)).toHaveValue("30");

  // The last page has no partner, and nothing follows it.
  await pageNumber(page).fill("40");
  await pageNumber(page).press("Enter");
  expect(await shown()).toEqual([40]);
  await expect(page.getByRole("button", { name: "次のページ" })).toBeDisabled();

  // The arrangement is remembered with the book.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByRole("button", { name: "見開き (2 ページ並べて)" })).toHaveAttribute("aria-pressed", "true");
  await expect(pageNumber(page)).toHaveValue("40");
});

test("going back returns to the same spot of a page, not to its top", async ({ page }) => {
  await openBook(page, "Book with contents");
  await pageNumber(page).fill("2");
  await pageNumber(page).press("Enter");
  await pageArea(page).evaluate((el) => el.scrollBy(0, 300));
  const before = await pageArea(page).evaluate((el) => el.scrollTop);
  await page.getByRole("tab", { name: "目次" }).click();
  await page.getByRole("tree", { name: "目次" }).getByRole("button", { name: /Chapter 3 by name/ }).click();
  await expect(pageNumber(page)).toHaveValue("30");

  await page.getByRole("button", { name: "2 ページに戻る" }).click();
  await expect(pageNumber(page)).toHaveValue("2");
  expect(Math.abs((await pageArea(page).evaluate((el) => el.scrollTop)) - before)).toBeLessThanOrEqual(2);
});

test("the summary of the chapter being read sits with the table of contents, written once and kept", async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("tab", { name: "目次" }).click();
  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await pageNumber(page).fill("2");
  await pageNumber(page).press("Enter");
  const summary = page.getByRole("region", { name: "この章の要約" });
  // The background work is paused in tests, so nothing is there yet.
  await expect(summary).toContainText("Chapter 1");
  await expect(summary).toContainText("まだありません");
  // How many of the book's chapters have one is said here, with the summaries themselves.
  await expect(summary.getByRole("status")).toHaveText("本全体の要約: 0 / 3 章");
  await summary.getByRole("button", { name: "今作る" }).click();
  await expect(summary).toContainText("章の要約です。");
  await expect(summary.getByRole("status")).toHaveText("本全体の要約: 1 / 3 章");
  await expect(summary.getByRole("button", { name: "作り直す" })).toBeVisible();
  const saves = () => page.evaluate(() => (window as unknown as { calls: string[] }).calls.filter((c) => c === "save_summary").length);
  expect(await saves()).toBe(1);

  // Another chapter has its own; coming back shows the saved one without writing it again.
  await pageNumber(page).fill("12");
  await pageNumber(page).press("Enter");
  await expect(summary).toContainText("Chapter 2");
  await expect(summary).toContainText("まだありません");
  await pageNumber(page).fill("2");
  await pageNumber(page).press("Enter");
  await expect(summary).toContainText("章の要約です。");
  expect(await saves()).toBe(1);
});

test("a web address that is only printed in the text opens in the browser", async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await pageNumber(page).fill("6");
  await pageNumber(page).press("Enter");
  // The full stop after the address is not part of it.
  await page.getByRole("button", { name: "https://example.org/plain", exact: true }).click();
  // An address broken over two lines is one address, clickable on both lines.
  const broken = page.getByRole("button", { name: "https://example.org/back-of-the-envelope.html", exact: true });
  await expect(broken).toHaveCount(2);
  await broken.last().click();
  expect(await page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual([
    "https://example.org/plain",
    "https://example.org/back-of-the-envelope.html",
  ]);
});

test("search lists matches and marks them on the page", async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.keyboard.press("Meta+f");
  await page.getByRole("searchbox", { name: "この本の中を検索" }).fill("of 1");
  await expect(page.getByRole("list", { name: "検索結果" }).getByRole("listitem")).toHaveCount(11);
  await page.getByRole("searchbox", { name: "この本の中を検索" }).press("Enter");
  await page.getByRole("searchbox", { name: "この本の中を検索" }).press("Enter");
  await expect(pageNumber(page)).toHaveValue("10");
  await expect.poll(() => highlighted(page, "search-active")).toEqual(["of 1"]);

  // The marks belong to the search tab. On another tab nothing in sight says where they come
  // from, and they were taken for the reader's own marker.
  await page.getByRole("tab", { name: "目次" }).click();
  await expect.poll(() => highlighted(page, "search-match")).toEqual([]);
  await expect.poll(() => highlighted(page, "search-active")).toEqual([]);
  // Stepping to the next match brings the tab back, and its marks with it.
  await page.keyboard.press("Meta+g");
  await expect(page.getByRole("tab", { name: "この本の中を検索" })).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => highlighted(page, "search-active")).toEqual(["of 1"]);
});

test("zooming keeps the reader on the same spot of the page", async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("button", { name: "縦に続けて" }).click();
  await pageNumber(page).fill("20");
  await pageNumber(page).press("Enter");
  // A little way into the page, as when reading.
  await pageArea(page).evaluate((el) => el.scrollBy(0, 200));
  await expect(pageNumber(page)).toHaveValue("20");
  await page.getByRole("combobox", { name: "表示の大きさ" }).selectOption("200");
  await expect(pageNumber(page)).toHaveValue("20");
});

test("selected text stays selected, and in place, when the zoom changes", async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await selectText(page, /^Page 1$/);
  await page.keyboard.press("Meta+=");
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("Page 1");
  // The invisible text still sits on the drawn text: both scale with the page.
  const text = (await page.locator(".textLayer span", { hasText: /^Page 1$/ }).boundingBox())!;
  const canvas = (await page.locator("main canvas").first().boundingBox())!;
  expect(Math.round(((text.x - canvas.x) / canvas.width) * 612)).toBe(100);
});

test("Japanese text in a font that only names its character table is shown and can be found", async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await pageNumber(page).fill("8");
  await pageNumber(page).press("Enter");
  await expect(page.locator("main").getByText("日本語")).toBeVisible();
});
