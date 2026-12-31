import { expect, test, type Page } from "@playwright/test";

import type { RecognizedLine, RecognizedPage } from "@/lib/api/kindle";

import type { FakeKindle } from "./harness/tauriMock";

const TITLE = "A Sample Book";
const PITCH = 40;

/** A line as Vision gives it: heights differ from line to line although the letters do not. */
function line(text: string, row: number, { left = 100, right = 1700 } = {}): RecognizedLine {
  const height = [28, 36, 24, 33][row % 4];
  return { text, left, top: 100 + row * PITCH - height / 2, width: right - left, height };
}
const pageOf = (...lines: RecognizedLine[]): RecognizedPage => ({ width: 1800, height: 1200, lines });

async function openWatching(page: Page, read?: FakeKindle["page"]) {
  await page.addInitScript((kindle) => Object.assign(window, { kindle }), { picks: TITLE, page: read } satisfies FakeKindle);
  await page.goto("/?window=kindle");
  await page.getByRole("button", { name: "Kindle のウィンドウを選ぶ…" }).click();
  await expect(page.getByRole("status")).toHaveText(`接続中: ${TITLE}`);
}

const translate = (page: Page) => page.getByRole("button", { name: "今のページを訳す" }).click();
const paragraphs = (page: Page) => page.locator("button[aria-expanded]");

/** The English each paragraph was put together from, in order. */
async function sources(page: Page, count: number): Promise<string[]> {
  await expect(paragraphs(page)).toHaveCount(count);
  await expect(page.getByText("訳しています…")).toHaveCount(0);
  for (let i = 0; i < count; i++) await paragraphs(page).nth(i).click();
  return page.locator("button[aria-expanded] + p").allTextContents();
}

test("the library opens the Kindle window", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Kindle の画面を翻訳…" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { calls: string[] }).calls)).toContain("open_kindle_window");
});

test("the page is translated paragraph by paragraph, and a click shows the English", async ({ page }) => {
  await openWatching(
    page,
    pageOf(
      line("The scheduler keeps a queue. It takes the next", 0, { left: 150 }),
      line("task when a worker is idle.", 1, { right: 700 }),
      line("A second queue removed the delay.", 2, { left: 150, right: 900 }),
    ),
  );
  await translate(page);
  await expect(paragraphs(page)).toHaveText(["訳1。訳2。", "訳1。"]);
  expect(await sources(page, 2)).toEqual([
    "The scheduler keeps a queue. It takes the next task when a worker is idle.",
    "A second queue removed the delay.",
  ]);
});

test("paragraphs come from indents and not from uneven line heights", async ({ page }) => {
  await openWatching(
    page,
    pageOf(
      line("One long paragraph goes on over several lines of", 0, { left: 150 }),
      line("the page. Its lines end at the edge of the page.", 1),
      line("Even a sentence that ends at the very edge there.", 2),
      line("does not end it, and a bro-", 3),
      line("ken word is put back together at the end.", 4),
      line("Only the indent says that this line begins a new", 5, { left: 150 }),
      line("paragraph of the book.", 6, { right: 600 }),
    ),
  );
  await translate(page);
  const read = await sources(page, 2);
  expect(read[0]).toContain("and a broken word is put back");
  expect(read[1]).toBe("Only the indent says that this line begins a new paragraph of the book.");
});

test("a list keeps its items apart and each item whole, also where a bullet was not read", async ({ page }) => {
  await openWatching(
    page,
    pageOf(
      { ...line("A SAMPLE BOOK: VOLUME 2", 0, { left: 700, right: 1100 }), height: 18 },
      line("• The first item is long enough to need a second", 4, { left: 120 }),
      line("line, which stands under its words.", 5, { left: 150, right: 900 }),
      line("The bullet of this item was not read, and it goes", 6, { left: 125 }),
      line("on as well.", 7, { left: 150, right: 350 }),
      line("• A short one", 8, { left: 120, right: 400 }),
      line("Text right after the list, which fills its line and", 9),
      line("ends on the next.", 10, { right: 450 }),
      line("A heading", 11, { right: 300 }),
      line("The text under the heading, with no wider gap there", 12),
      line("than anywhere else.", 13, { right: 500 }),
    ),
  );
  await translate(page);
  expect(await sources(page, 6)).toEqual([
    "• The first item is long enough to need a second line, which stands under its words.",
    "The bullet of this item was not read, and it goes on as well.",
    "• A short one",
    "Text right after the list, which fills its line and ends on the next.",
    "A heading",
    "The text under the heading, with no wider gap there than anywhere else.",
  ]);
});

test("a line read in two pieces stays one line, and Kindle's own words are left out", async ({ page }) => {
  await openWatching(
    page,
    pageOf(
      line("which most readers would notice. It removed", 0),
      line("and the", 1, { left: 1210, right: 1700 }),
      line("almost all of it,", 1, { right: 1200 }),
      line("implementation needed fewer lines.", 2, { right: 900 }),
      line("Page 12 of 300 • 4%", 20, { left: 800, right: 1000 }),
      line("Location 1234", 21, { left: 100, right: 300 }),
    ),
  );
  await translate(page);
  expect(await sources(page, 1)).toEqual([
    "which most readers would notice. It removed almost all of it, and the implementation needed fewer lines.",
  ]);
});

test("two columns are read one after the other, with a sentence joined across them", async ({ page }) => {
  const left = { left: 100, right: 850 };
  const right = { left: 950, right: 1700 };
  await openWatching(
    page,
    pageOf(
      line("The left column has a first line", 0, left),
      line("the words of the right column", 0, right),
      line("and a second one, and its last", 1, left),
      line("finish that sentence. The rest", 1, right),
      line("sentence goes on at the top.", 2, { ...left, right: 840 }),
      line("follows below, line after line", 2, right),
      line("This one has no end yet but", 3, left),
      line("until the page is over.", 3, { ...right, right: 1300 }),
    ),
  );
  await translate(page);
  expect(await sources(page, 1)).toEqual([
    "The left column has a first line and a second one, and its last sentence goes on at the top. " +
      "This one has no end yet but the words of the right column finish that sentence. The rest " +
      "follows below, line after line until the page is over.",
  ]);
});

test("a window that is not Kindle's is turned down, and a closed chooser says nothing", async ({ page }) => {
  const refused = "選ばれたのは Kindle のウィンドウではありません。何も読み取っていません";
  await page.addInitScript((kindle) => Object.assign(window, { kindle }), { picks: { refused } } satisfies FakeKindle);
  await page.goto("/?window=kindle");
  const choose = page.getByRole("button", { name: "Kindle のウィンドウを選ぶ…" });
  await choose.click();
  await expect(page.getByRole("alert")).toHaveText(refused);
  await page.evaluate(() => Object.assign(window, { kindle: { picks: null } }));
  await choose.click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(choose).toBeEnabled();
});

test("the reader can stop, and closing Kindle ends it with the translation still there", async ({ page }) => {
  await openWatching(page, pageOf(line("One sentence to read.", 0)));
  await page.getByRole("button", { name: "停止" }).click();
  await expect(page.getByRole("button", { name: "今のページを訳す" })).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { calls: string[] }).calls)).toContain("stop_kindle");

  await page.getByRole("button", { name: "Kindle のウィンドウを選ぶ…" }).click();
  await translate(page);
  await expect(paragraphs(page)).toHaveText(["訳1。"]);
  await page.evaluate(() => (window as unknown as { sendAppEvent: (name: string) => void }).sendAppEvent("kindle-ended"));
  await expect(page.getByRole("alert")).toContainText("読み取りを終えました");
  await expect(page.getByRole("button", { name: "Kindle のウィンドウを選ぶ…" })).toBeVisible();
  await expect(paragraphs(page)).toHaveText(["訳1。"]);
});

test("a hidden window and a page without words are explained", async ({ page }) => {
  const refused = "Kindle の画面が届いていません。";
  await openWatching(page, { refused });
  await translate(page);
  await expect(page.getByRole("alert")).toHaveText(refused);
  await page.evaluate((title) => Object.assign(window, { kindle: { picks: title } }), TITLE);
  await translate(page);
  await expect(page.getByText("読み取れる文字がありませんでした")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("nothing read from Kindle is saved", async ({ page }) => {
  await openWatching(page, pageOf(line("A private sentence.", 0)));
  await translate(page);
  await expect(paragraphs(page)).toHaveText(["訳1。"]);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("private sentence");
  const calls = await page.evaluate(() => (window as unknown as { calls: string[] }).calls);
  expect(calls.filter((c) => c.startsWith("save_"))).toEqual([]);
});
