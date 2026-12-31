import { expect, test, type Page, type Request } from "@playwright/test";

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

/** What the app hears from Rust when Kindle shows something else. */
const turnTo = (page: Page, shown: RecognizedPage) =>
  page.evaluate(
    (kindle) => {
      Object.assign(window, { kindle });
      (window as unknown as { sendAppEvent: (name: string) => void }).sendAppEvent("kindle-turned");
    },
    { picks: TITLE, page: shown } satisfies FakeKindle,
  );
const asksToTranslate = (request: Request) =>
  request.url().endsWith("/api/chat") && (request.postData()?.includes('"translations"') ?? false);
const paragraphs = (page: Page) => page.locator("button[aria-expanded]");

/** The English each paragraph was put together from, in order. */
async function sources(page: Page, count: number): Promise<string[]> {
  await expect(paragraphs(page)).toHaveCount(count);
  await expect(page.getByText("訳しています…")).toHaveCount(0);
  return page.locator("button[aria-expanded] + p").allTextContents();
}

test("the library opens the Kindle window", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Kindle の画面を翻訳…" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { calls: string[] }).calls)).toContain("open_kindle_window");
});

test("the page is translated paragraph by paragraph, with the English below", async ({ page }) => {
  await openWatching(
    page,
    pageOf(
      line("The scheduler keeps a queue. It takes the next", 0, { left: 150 }),
      line("task when a worker is idle.", 1, { right: 700 }),
      line("A second queue removed the delay.", 2, { left: 150, right: 900 }),
    ),
  );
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
  await expect(page.getByRole("button", { name: "停止" })).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { calls: string[] }).calls)).toContain("stop_kindle");

  await page.getByRole("button", { name: "Kindle のウィンドウを選ぶ…" }).click();
  await expect(paragraphs(page)).toHaveText(["訳1。"]);
  await page.evaluate(() => (window as unknown as { sendAppEvent: (name: string) => void }).sendAppEvent("kindle-ended"));
  await expect(page.getByRole("alert")).toContainText("読み取りを終えました");
  await expect(page.getByRole("button", { name: "Kindle のウィンドウを選ぶ…" })).toBeVisible();
  await expect(paragraphs(page)).toHaveText(["訳1。"]);
});

test("a hidden window and a page without words are explained", async ({ page }) => {
  const refused = "Kindle の画面が届いていません。";
  await openWatching(page, { refused });
  await expect(page.getByRole("alert")).toHaveText(refused);
  await turnTo(page, pageOf());
  await expect(page.getByText("読み取れる文字がありませんでした")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("neither the English nor anything in the library is saved from Kindle", async ({ page }) => {
  await openWatching(page, pageOf(line("A private sentence.", 0)));
  await expect(paragraphs(page)).toHaveText(["訳1。"]);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("private sentence");
  const calls = await page.evaluate(() => (window as unknown as { calls: string[] }).calls);
  expect(calls.filter((c) => c.startsWith("save_"))).toEqual([]);
});

test("the translation follows the page, and a page seen before comes back without the AI", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (asksToTranslate(request)) asked.push(request.postData() ?? "");
  });
  const first = pageOf(line("The first page has one sentence.", 0));
  const second = pageOf(line("The second page has two. This is the other.", 0));
  await openWatching(page, first);
  await expect(paragraphs(page)).toHaveText(["訳1。"]);
  await turnTo(page, second);
  await expect(paragraphs(page)).toHaveText(["訳1。訳2。"]);
  expect(asked).toHaveLength(2);

  // Read with a comma more this time, as happens between two pictures of one page.
  await turnTo(page, pageOf(line("The first page, has one sentence.", 0)));
  await expect(paragraphs(page)).toHaveText(["訳1。"]);
  await page.waitForTimeout(500);
  expect(asked).toHaveLength(2);

  // Asked for by the reader, it is translated anew.
  await page.getByRole("button", { name: "訳し直す" }).click();
  await expect.poll(() => asked.length).toBe(3);
});

test("translations are still there after stopping, and after the window was closed", async ({ page }) => {
  let asked = 0;
  page.on("request", (request) => {
    if (asksToTranslate(request)) asked++;
  });
  const shown = pageOf(line("The first page has one sentence.", 0));
  await openWatching(page, shown);
  await expect(paragraphs(page)).toHaveText(["訳1。"]);
  await page.getByRole("button", { name: "停止" }).click();
  await expect(page.getByRole("button", { name: "Kindle のウィンドウを選ぶ…" })).toBeVisible();
  await expect(paragraphs(page)).toHaveText(["訳1。"]);

  // Opened again: everything the window itself held is gone.
  await openWatching(page, shown);
  await expect(paragraphs(page)).toHaveText(["訳1。"]);
  expect(asked).toBe(1);
});

test("a menu over the same page changes nothing on screen", async ({ page }) => {
  const text = line("A long enough sentence that fills the only line of this page.", 5);
  await openWatching(page, pageOf(text));
  await paragraphs(page).first().click();
  await expect(paragraphs(page).first()).toHaveAttribute("aria-expanded", "false");
  await turnTo(page, pageOf(line("Aa Search", 0, { left: 1500 }), text));
  await page.waitForTimeout(500);
  await expect(paragraphs(page)).toHaveCount(1);
  // The English the reader had closed is still closed.
  await expect(paragraphs(page).first()).toHaveAttribute("aria-expanded", "false");
});

test("turning the page drops the one being translated, and turning back takes it up where it was", async ({ page }) => {
  let hold = false;
  const asked: string[] = [];
  await page.route("**/api/chat", async (route) => {
    const prompt = route.request().postData() ?? "";
    if (!asksToTranslate(route.request())) return route.continue();
    asked.push(prompt);
    // The second paragraph takes long.
    if (hold && prompt.includes("Paragraph two")) return;
    await route.continue();
  });
  hold = true;
  const first = pageOf(line("Paragraph one is here.", 0, { right: 500 }), line("Paragraph two is here.", 5, { right: 500 }));
  await openWatching(page, first);
  await expect(page.getByText("1/2 段落")).toBeVisible();
  await expect.poll(() => asked.length).toBe(2);
  await turnTo(page, pageOf(line("Another page is here.", 0)));
  await expect(paragraphs(page)).toHaveCount(1);
  await expect(page.getByText("訳しています…")).toHaveCount(0);

  hold = false;
  await turnTo(page, first);
  await expect(paragraphs(page)).toHaveCount(2);
  expect(asked.filter((prompt) => prompt.includes("Paragraph one"))).toHaveLength(1);
});

/** The paragraphs that notes were asked for, in order. */
function notesAsked(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const body = request.url().endsWith("/api/chat") ? (request.postData() ?? "") : "";
    if (body.includes('"notes"')) asked.push(/\\"\\"\\"\\n(.*?)\\n\\"\\"\\"/.exec(body)?.[1] ?? body);
  });
  return asked;
}
const notes = (page: Page) => page.locator("dl[aria-label='英語の表現'] > div");

test("every paragraph is open, its sentences paired and its hard English explained", async ({ page }) => {
  const asked = notesAsked(page);
  const first = "This is an open-ended question. You should watch out for it.";
  await openWatching(page, pageOf(line(first, 0), line("Plain words.", 5, { right: 500 }), line("There is nothing hard in this one.", 10)));
  await expect(paragraphs(page)).toHaveCount(3);
  const english = page.locator("button[aria-expanded] + p");
  await expect(english).toHaveCount(3);
  await paragraphs(page).first().locator("span").nth(1).hover();
  await expect(english.first().locator("span.bg-blue-500\\/20")).toHaveText("You should watch out for it.");
  await english.first().locator("span").first().hover();
  await expect(paragraphs(page).first().locator("span.bg-blue-500\\/20")).toHaveText("訳1。");

  await expect(notes(page)).toHaveCount(2);
  await notes(page).filter({ hasText: "答えが決まっていない" }).hover();
  await expect(english.first().locator("mark")).toHaveText("open-ended");

  // From the top, and not for a few words like a heading.
  await expect.poll(() => asked).toEqual([first, "There is nothing hard in this one."]);
  await expect(page.getByText("解説を作っています…")).toHaveCount(0);

  // A click leaves only the translation, and another brings everything back.
  await paragraphs(page).first().click();
  await expect(english).toHaveCount(2);
  await expect(notes(page)).toHaveCount(0);
  await paragraphs(page).first().click();
  await expect(notes(page)).toHaveCount(2);
  expect(asked).toHaveLength(2);
});

test("notes are written one at a time, and turning the page gives up the rest", async ({ page }) => {
  const asked = notesAsked(page);
  await page.route("**/api/chat", (route) => {
    // The first never comes back.
    if (route.request().postData()?.includes('"notes"') && route.request().postData()?.includes("The first paragraph")) return;
    return route.continue();
  });
  const first = "The first paragraph has quite some words.";
  await openWatching(page, pageOf(line(first, 0, { right: 600 }), line("The second paragraph has them as well.", 5, { right: 600 })));
  await expect(page.getByText("解説を作っています…")).toHaveCount(1);
  await page.waitForTimeout(300);
  expect(asked).toEqual([first]);
  // The page can be translated again meanwhile.
  await expect(page.getByRole("button", { name: "訳し直す" })).toBeEnabled();

  const next = "This page has an open-ended question on it.";
  await turnTo(page, pageOf(line(next, 0)));
  await expect(notes(page)).toHaveCount(1);
  await expect(page.getByText("解説を作っています…")).toHaveCount(0);
  expect(asked).toEqual([first, next]);
});

test("notes are still there after the window was closed, also that there were none", async ({ page }) => {
  const asked = notesAsked(page);
  const shown = pageOf(line("This is quite an open-ended question.", 0, { right: 600 }), line("There is nothing hard in this one.", 5));
  await openWatching(page, shown);
  await expect.poll(() => asked.length).toBe(2);
  await expect(page.getByText("解説を作っています…")).toHaveCount(0);

  await openWatching(page, shown);
  await expect(notes(page)).toHaveCount(1);
  await page.waitForTimeout(300);
  expect(asked).toHaveLength(2);
});

test("notes that cannot be written say why once and can be tried again", async ({ page }) => {
  let fail = true;
  await page.route("**/api/chat", (route) =>
    fail && route.request().postData()?.includes('"notes"') ? route.fulfill({ status: 500, body: "broken", headers: { "Access-Control-Allow-Origin": "*" } }) : route.continue(),
  );
  await openWatching(page, pageOf(line("This is quite an open-ended question.", 0, { right: 600 }), line("This is another open-ended question here.", 5)));
  await expect(page.getByText(/Ollama がエラーを返しました/)).toHaveCount(1);
  fail = false;
  await page.getByRole("button", { name: "もう一度試す" }).click();
  await expect(notes(page)).toHaveCount(2);
  await expect(page.getByText(/Ollama がエラーを返しました/)).toHaveCount(0);
});

/** A Mac with a translation of its own: what some sentences become. */
const withMac = (page: Page, macTranslation: Record<string, string>) =>
  page.addInitScript((given) => Object.assign(window, { macTranslation: given }), macTranslation);

test("the Mac translates sentence by sentence, without the AI", async ({ page }) => {
  // Also with no AI installed.
  await page.route(/\/api\/(tags|show|chat)$/, (route) => route.abort());
  await withMac(page, { "The first one.": "一つ目。", "The second one.": "二つ目。", "It has 1億 users.": "1億人います。" });
  await openWatching(page, pageOf(line("The first one. The second one.", 0, { right: 900 }), line("It has 100 million users.", 5)));
  await expect(paragraphs(page)).toHaveText(["一つ目。二つ目。", "1億人います。"]);
  await expect(page.getByRole("alert")).toHaveCount(0);
  // Only the notes need it.
  await expect(page.getByText("英語の解説を作れませんでした。")).toBeVisible();
  // The English is shown as it is in the book.
  await expect(page.locator("button[aria-expanded] + p").nth(1)).toHaveText("It has 100 million users.");
});

test("a sentence whose number came out wrong is translated again, and marked if it stays wrong", async ({ page }) => {
  await withMac(page, {
    // Right only as it was written.
    "There are 2億 shops.": "20億の店があります。",
    "There are 200 million shops.": "2億の店があります。",
    // Wrong both ways, and the stand-in for the AI knows no numbers.
    "It stores 5億 photos.": "50億枚の写真があります。",
    "It stores 500 million photos.": "5000万枚の写真があります。",
  });
  await openWatching(page, pageOf(line("There are 200 million shops.", 0, { right: 900 }), line("It stores 500 million photos.", 5)));
  await expect(paragraphs(page)).toHaveText(["2億の店があります。", "50億枚の写真があります。(数字は原文で確認)"]);
});

test("a sentence that runs over to the next page is made whole on both", async ({ page }) => {
  const english = page.locator("button[aria-expanded] + p");
  const fromPrevious = page.getByText(/前のページから続く文/);
  const intoNext = page.getByText(/次のページへ続く文/);
  const first = pageOf(line("This page is finished here. But the idea sheds some", 0));
  const second = pageOf(line("light on the design. A new sentence follows it.", 0, { right: 900 }), line("The end of the sec-", 5));
  const third = pageOf(line("Here a page begins with a capital.", 0));

  await openWatching(page, first);
  await expect(english).toHaveText(["This page is finished here. But the idea sheds some"]);
  await expect(intoNext).toHaveCount(0);

  await turnTo(page, second);
  await expect(english).toHaveText([
    "But the idea sheds some light on the design. A new sentence follows it.",
    "The end of the sec-",
  ]);
  await expect(paragraphs(page).first()).toHaveText("訳1。訳2。");
  await expect(fromPrevious).toBeVisible();

  // Back again: known to come before, although Kindle does not say so.
  await turnTo(page, first);
  await expect(english).toHaveText(["This page is finished here. But the idea sheds some light on the design."]);
  await expect(intoNext).toBeVisible();
  await expect(fromPrevious).toHaveCount(0);

  // A menu over it is still the same page.
  await turnTo(page, pageOf(...first.lines, line("Aa Search", 20, { left: 1500 })));
  await page.waitForTimeout(400);
  await expect(english).toHaveCount(1);

  // A capital may as well begin something new.
  await turnTo(page, second);
  await turnTo(page, third);
  await expect(english).toHaveText(["Here a page begins with a capital."]);
  await expect(fromPrevious).toHaveCount(0);
});

test("pages are joined in the order Kindle gives, and not across a jump", async ({ page }) => {
  const english = page.locator("button[aria-expanded] + p");
  // Both begin and end in the middle of a sentence, so only the page number tells the order.
  const at = (number: number, text: string) => pageOf(line(text, 0), line(`Page ${number} of 300 • 4%`, 25, { right: 500 }));
  const eleven = "goes on from page ten. This one runs over to";
  const twelve = "the page after it. That one runs over to";
  await openWatching(page, at(12, twelve));
  await expect(english).toHaveText([twelve]);
  await turnTo(page, at(11, eleven));
  await expect(english).toHaveText([`${eleven} the page after it.`]);
  await turnTo(page, at(12, twelve));
  await expect(english).toHaveText([`This one runs over to ${twelve}`]);
  await turnTo(page, at(80, "another chapter is here."));
  await expect(english).toHaveText(["another chapter is here."]);
});
