import { expect, test } from "@playwright/test";

import { highlighted, openBook, pageArea, pageNumber } from "./helpers";

const pane = (page: import("@playwright/test").Page) => page.locator("aside", { has: page.getByRole("separator", { name: "翻訳の幅を変える" }) });

test.beforeEach(async ({ page }) => {
  // Background work paused, so the tests see only what the reader asked for.
  await openBook(page, "Plain book");
});

test("each sentence is translated and pointing at either side marks the other", async ({ page }) => {
  await page.keyboard.press("Meta+t");
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
  // A heading and three paragraphs, with 1, 4, 2 and 1 sentences.
  const paragraphs = pane(page).locator("p.text-sm");
  await expect(paragraphs).toHaveCount(4);
  expect(await paragraphs.evaluateAll((ps) => ps.map((p) => p.querySelectorAll("span").length))).toEqual([1, 4, 2, 1]);

  // Translation to original.
  await paragraphs.nth(2).locator("span").first().hover();
  await expect.poll(() => highlighted(page, "translation-hover")).toEqual([expect.stringContaining("distributed caches")]);

  // Original to translation.
  // Tried again if need be: the page looks under the pointer on the next frame after it moved,
  // and a single move (a real hand makes many) is lost when the page is redrawn in between.
  // That failed 2 times in 20.
  const word = page.locator(".textLayer span", { hasText: "practice" }).first();
  await expect(async () => {
    await page.mouse.move(0, 0);
    await word.hover();
    await expect(paragraphs.nth(3).locator("span.bg-blue-500\\/20")).toHaveCount(1, { timeout: 1000 });
  }).toPass();
});

test("notes on hard English sit under their paragraph and mark the expression", async ({ page }) => {
  await page.keyboard.press("Meta+t");
  const note = pane(page).locator("dl[aria-label='英語の表現'] > div", { hasText: "open-ended" });
  await expect(note).toBeVisible({ timeout: 15_000 });
  // Right under the first body paragraph, not in a list at the top.
  const paragraph = await pane(page).locator("p.text-sm").nth(1).boundingBox();
  const noteBox = await note.boundingBox();
  expect(noteBox!.y).toBeGreaterThan(paragraph!.y + paragraph!.height - 1);
  expect(noteBox!.y - (paragraph!.y + paragraph!.height)).toBeLessThan(40);
  await note.hover();
  await expect.poll(() => highlighted(page, "translation-hover")).toEqual(["open-ended"]);
});

test("clicking a note does not move the reader to another page", async ({ page }) => {
  // The bug: in continuous scroll, the click centered the expression near the top of page 4,
  // which made page 3 the current page and switched the translation to it.
  await page.getByRole("button", { name: "縦に続けて" }).click();
  await pageNumber(page).fill("4");
  await pageNumber(page).press("Enter");
  await page.keyboard.press("Meta+t");
  const note = pane(page).locator("dl[aria-label='英語の表現'] > div", { hasText: "open-ended" });
  await expect(note).toBeVisible({ timeout: 15_000 });
  for (const scroll of [0, 600]) {
    // Once with the expression on screen, once scrolled away from it.
    await pageArea(page).evaluate((el, by) => el.scrollBy(0, by), scroll);
    await page.waitForTimeout(200);
    await note.click();
    await page.waitForTimeout(400);
    await expect(pageNumber(page)).toHaveValue("4");
    await expect(pane(page).getByText("4 ページ")).toBeVisible();
  }
});

test("the next page is translated before notes are written for the page on screen", async ({ page }) => {
  await page.keyboard.press("Meta+t");
  await expect(pane(page).locator("dl[aria-label='英語の表現']").first()).toBeVisible({ timeout: 15_000 });
  // What was asked of the AI, in order: the fake Ollama answers translations with "訳N。".
  const saves = await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("store") ?? "{}");
    return (store.translations as { pageNumber: number; createdAt: string; data: { notes?: unknown } }[])
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((t) => t.pageNumber);
  });
  // Page 2 was saved (translated) by the time page 1 got its notes.
  expect(saves).toContain(2);
});

test("a page written in Japanese is not translated", async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await page.keyboard.press("Meta+t");
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();

  // Page 8 is in Japanese, with a few English words.
  await pageNumber(page).fill("8");
  await pageNumber(page).press("Enter");
  await expect(pane(page).getByText("このページは日本語なので、翻訳しません。")).toBeVisible();
  await expect(pane(page).getByText("訳1。")).toHaveCount(0);
});

test("the reader can overrule the app's guess of a page's language, and that is kept", async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await page.keyboard.press("Meta+t");
  const turnTo = async (n: number) => {
    await pageNumber(page).fill(String(n));
    await pageNumber(page).press("Enter");
  };
  const notTranslated = pane(page).getByText("このページは日本語なので、翻訳しません。");

  // Taken for Japanese, translated anyway.
  await turnTo(8);
  await pane(page).getByRole("button", { name: "それでも翻訳する" }).click();
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
  await expect(notTranslated).toHaveCount(0);

  // Taken for English, marked as Japanese.
  await turnTo(9);
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
  await pane(page).getByRole("button", { name: "翻訳の操作" }).click();
  await page.getByRole("menuitemradio", { name: "翻訳しない", exact: true }).click();
  await expect(notTranslated).toBeVisible();

  // Both stand: after a restart, and when the page is translated again.
  await page.goto("/");
  await expect(notTranslated).toBeVisible();
  await turnTo(8);
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
  await pane(page).getByRole("button", { name: "訳し直す" }).click();
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
  await expect(notTranslated).toHaveCount(0);
});

test("a note about an expression that is not on the page is left out", async ({ page }) => {
  // The stand-in AI, like a real one now and then, hands back "watch out for" for any page:
  // it is one of the examples in the instructions it is given. This page does not have it.
  await openBook(page, "Book with contents");
  await pageNumber(page).fill("2");
  await pageNumber(page).press("Enter");
  await page.keyboard.press("Meta+t");
  await expect(pane(page).getByText("2 ページ")).toBeVisible();
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
  // The line about notes goes away once they are written (here: none worth keeping).
  await expect(pane(page).getByText(/難しい英語の表現の解説/)).toHaveCount(0, { timeout: 15_000 });
  await expect(pane(page).locator("dl[aria-label='英語の表現']")).toHaveCount(0);
});

test("calling a book Japanese and then English again keeps the translations it already has", async ({ page }) => {
  await page.keyboard.press("Meta+t");
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
  const saves = () =>
    page.evaluate(() => (window as unknown as { calls: string[] }).calls.filter((c) => c === "save_page_translation").length);
  const choose = async (name: string) => {
    await pane(page).getByRole("button", { name: "翻訳の操作" }).click();
    await page.getByRole("menuitemradio", { name }).click();
  };
  // The next page and the notes are still being written at first: wait until nothing is.
  const quiet = async () => {
    let last = -1;
    await expect
      .poll(async () => {
        const now = await saves();
        const same = now === last;
        last = now;
        return same;
      }, { intervals: [700] })
      .toBe(true);
    return last;
  };
  const before = await quiet();

  await choose("日本語の本: 翻訳しない");
  await expect(pane(page).getByText("日本語の本なので、翻訳しません。")).toBeVisible();
  // Translating a book takes the local AI hours: a change of mind must not throw that away.
  await choose("英語の本: 全ページを翻訳する");
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
  expect(await quiet()).toBe(before);
});

test("a Japanese book is found to be one, said to be one, and not translated, also not a page of code", async ({ page }) => {
  await page.evaluate(() => Object.assign(window, { nextPick: "/books/japanese.pdf" }));
  await page.getByRole("tab", { name: "本棚 (登録した本)" }).click();
  await page.getByRole("button", { name: "PDF を追加…" }).click();
  await expect(pageNumber(page)).toHaveValue("1");
  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await page.keyboard.press("Meta+t");
  const notTranslated = pane(page).getByText("日本語の本なので、翻訳しません。");
  await expect(notTranslated).toBeVisible();

  // No translation is under way and none is said to be: the column has no progress to show.
  await expect(page.getByTitle("この本の翻訳の進み具合")).toHaveCount(0);
  // And none to do again: that button looked like the way to get a translation.
  await expect(pane(page).getByRole("button", { name: "訳し直す" })).toBeHidden();

  // Page 3 has only a command and a line of code: Latin letters, but nothing to translate.
  await pageNumber(page).fill("3");
  await pageNumber(page).press("Enter");
  await expect(pane(page).getByText("3 ページ")).toBeVisible();
  await expect(notTranslated).toBeVisible();
  await expect(pane(page).getByText("訳1。")).toHaveCount(0);

  // What the app took the book for is written in the translation column's menu, with
  // everything else about translating, and not in the library.
  const menu = async () => {
    await pane(page).getByRole("button", { name: "翻訳の操作" }).click();
    return page.getByRole("menu");
  };
  await expect(await menu()).toContainText("この本 (自動判定)");
  await expect(page.getByRole("menuitemradio", { name: "日本語の本: 翻訳しない" })).toBeChecked();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "「japanese」の操作" }).click();
  await expect(page.getByRole("menu")).not.toContainText("翻訳");
  await page.keyboard.press("Escape");

  // The reader can still ask for one page,
  await pageNumber(page).fill("4");
  await pageNumber(page).press("Enter");
  await expect(pane(page).getByText("4 ページ")).toBeVisible();
  await pane(page).getByRole("button", { name: "このページだけ翻訳する" }).click();
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();

  // or say that the app was wrong about the whole book: then every page is
  // translated, and stays so.
  await pageNumber(page).fill("5");
  await pageNumber(page).press("Enter");
  await expect(notTranslated).toBeVisible();
  await (await menu()).getByRole("menuitemradio", { name: "英語の本: 全ページを翻訳する" }).click();
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
  await expect(await menu()).toContainText("この本 (自分で指定)");
  await expect(page.getByRole("menuitemradio", { name: "英語の本: 全ページを翻訳する" })).toBeChecked();
  await page.keyboard.press("Escape");
  await page.goto("/");
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
});

test("in an open book both pages are translated, the left one above the right one", async ({ page }) => {
  await openBook(page, "Plain book");
  await page.getByRole("button", { name: "見開き (2 ページ並べて)" }).click();
  await page.getByRole("button", { name: "次のページ" }).click();
  await page.keyboard.press("Meta+t");

  // Only the left page's translation was shown; the right page had to be clicked to get its own.
  const left = pane(page).getByText("2 ページ", { exact: true });
  const right = pane(page).getByText("3 ページ", { exact: true });
  await expect(left).toBeVisible();
  await expect(right).toBeVisible();
  expect((await right.boundingBox())!.y).toBeGreaterThan((await left.boundingBox())!.y);
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("store") ?? "{}").translations ?? {}).length)).toBeGreaterThanOrEqual(2);

  // Touching the right page changes which page the app follows, not what is translated.
  await page.locator('main [data-page="3"] .textLayer').click({ position: { x: 5, y: 5 } });
  await expect(pageNumber(page)).toHaveValue("3");
  await expect(left).toBeVisible();
  await expect(right).toBeVisible();

  // One page at a time again: one translation.
  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await expect(left).toHaveCount(0);
  await expect(right).toBeVisible();
});

test("in an open Japanese book both pages say that they are not translated", async ({ page }) => {
  // The right page stayed at "not translated yet, starting soon" for good.
  await page.evaluate(() => Object.assign(window, { nextPick: "/books/japanese.pdf" }));
  await page.getByRole("tab", { name: "本棚 (登録した本)" }).click();
  await page.getByRole("button", { name: "PDF を追加…" }).click();
  await page.getByRole("button", { name: "見開き (2 ページ並べて)" }).click();
  await pageNumber(page).fill("4");
  await pageNumber(page).press("Enter");
  await page.keyboard.press("Meta+t");
  await expect(pane(page).getByText("5 ページ", { exact: true })).toBeVisible();
  await expect(pane(page).getByText("日本語の本なので、翻訳しません。")).toHaveCount(2);
});

test("a translation without notes stays hidden once the book is said to be Japanese", async ({ page }) => {
  await page.keyboard.press("Meta+t");
  await expect(pane(page).locator("dl[aria-label='英語の表現']").first()).toBeVisible({ timeout: 15_000 });
  // As the background leaves pages it translated ahead: without notes.
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("store")!);
    const first = store.translations.find((t: { pageNumber: number }) => t.pageNumber === 1);
    store.translations.push({ ...first, pageNumber: 10, data: { paragraphs: first.data.paragraphs } });
    localStorage.setItem("store", JSON.stringify(store));
  });
  await pane(page).getByRole("button", { name: "翻訳の操作" }).click();
  await page.getByRole("menuitemradio", { name: "日本語の本: 翻訳しない" }).click();
  await pageNumber(page).fill("10");
  await pageNumber(page).press("Enter");
  await expect(pane(page).getByText("10 ページ", { exact: true })).toBeVisible();
  const notTranslated = pane(page).getByText("日本語の本なので、翻訳しません。");
  await expect(notTranslated).toBeVisible();
  // It came back when its notes were written, right after.
  await page.waitForTimeout(1500);
  await expect(notTranslated).toBeVisible();
  await expect(pane(page).getByText("訳1。")).toHaveCount(0);
});

test("each item of a list is a paragraph of its own, with its number", async ({ page }) => {
  await page.evaluate(() => Object.assign(window, { nextPick: "/books/lists.pdf" }));
  await page.getByRole("tab", { name: "本棚 (登録した本)" }).click();
  await page.getByRole("button", { name: "PDF を追加…" }).click();
  await page.keyboard.press("Meta+t");
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
  const sources = () =>
    page.evaluate(() =>
      (JSON.parse(localStorage.getItem("store")!).translations as { pageNumber: number; data: { paragraphs: { sentences: { source: string }[] }[] } }[])
        .find((t) => t.pageNumber === 1)
        ?.data.paragraphs.map((p) => p.sentences.map((s) => s.source)),
    );
  await expect.poll(sources).toEqual([
    ["Key features"],
    ["• Fast startup on any machine"],
    ["• Low memory use, also with a large library of books"],
    // Nothing on the page tells this line from the end of the item above it.
    ["• Works offline To install it:"],
    ["1. Download the app."],
    ["2. Open the file."],
    ["3. Drag it to Applications."],
  ]);
});

test("clicking a translation brings its sentence into view sideways too", async ({ page }) => {
  // In a zoomed open book the right page is beside the screen, at a height that is on it.
  await page.getByRole("button", { name: "見開き (2 ページ並べて)" }).click();
  await pageNumber(page).fill("4");
  await pageNumber(page).press("Enter");
  await page.keyboard.press("Meta+t");
  const right = pane(page).locator("p.text-sm span", { hasText: "訳1。" });
  await expect(right).toHaveCount(8);
  await page.locator("main .textLayer").first().click({ position: { x: 5, y: 5 } });
  for (let i = 0; i < 6; i++) await page.keyboard.press("Meta+=");
  const area = page.locator("main .overflow-auto").first();
  await page.waitForTimeout(300);
  await area.evaluate((el) => el.scrollTo(0, 0));
  await right.nth(5).click();
  await expect
    .poll(() =>
      area.evaluate((el) => {
        const mark = ([...(CSS.highlights.get("translation-hover") ?? [])][0] as Range | undefined)?.getBoundingClientRect();
        const view = el.getBoundingClientRect();
        return mark !== undefined && mark.left < view.right && mark.right > view.left && mark.top >= view.top && mark.bottom <= view.bottom;
      }),
    )
    .toBe(true);
  expect(await area.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});

test("a large number that came out wrong is marked, also in a translation saved before", async ({ page }) => {
  await page.keyboard.press("Meta+t");
  await expect(pane(page).getByText("訳1。").first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("store")!).translations?.length ?? 0)).toBeGreaterThan(1);
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("store")!);
    const [first, second] = store.translations.find((t: { pageNumber: number }) => t.pageNumber === 1).data.paragraphs[1].sentences;
    Object.assign(first, { source: "It has 100 million users.", translation: "1000万人が使います。" });
    Object.assign(second, { source: "It stores 500 million photos.", translation: "5億枚の写真があります。" });
    localStorage.setItem("store", JSON.stringify(store));
  });
  await page.reload();
  await page.getByRole("button", { name: "Plain book", exact: true }).click();
  await expect(pane(page).locator("p.text-sm").nth(1)).toContainText("1000万人が使います。(数字は原文で確認)5億枚の写真があります。");
  await expect(pane(page).getByText("(数字は原文で確認)")).toHaveCount(1);
});
