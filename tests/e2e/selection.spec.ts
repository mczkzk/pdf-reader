import { expect, test, type Page } from "@playwright/test";

import { drag, openBook, settledBox } from "./helpers";

const selected = (page: Page) => page.evaluate(() => getSelection()!.toString().replace(/\s+/g, " ").trim());

/** Where a line of the page is, by some words in it. */
const lineAt = (page: Page, words: string | RegExp) => settledBox(page, page.locator(".textLayer span", { hasText: words }).first());

// The bug: past the last letter of a line the mouse is over the empty part of the page, which
// counted as the end of the page, so everything down to there was selected.
test("dragging past the end of a line selects no more than the line", async ({ page }) => {
  await openBook(page, "Book with contents");
  const box = await lineAt(page, /^Page 1$/);
  const y = box.y + box.height / 2;
  await drag(page, { x: box.x + 1, y }, { x: box.x + box.width + 60, y });
  expect(await selected(page)).toBe("Page 1");
});

test("dragging backward past the beginning of a line selects no more than the line", async ({ page }) => {
  await openBook(page, "Book with contents");
  const box = await lineAt(page, /^Page 1$/);
  const y = box.y + box.height / 2;
  await drag(page, { x: box.x + box.width - 1, y }, { x: box.x - 40, y });
  expect(await selected(page)).toBe("Page 1");
});

test("a paragraph is selected to its end from the empty part beside its short last line", async ({ page }) => {
  await openBook(page, "Plain book");
  const first = await lineAt(page, "This makes it useful");
  const last = await lineAt(page, /^reshuffle of data\.$/);
  await drag(page, { x: first.x + 1, y: first.y + first.height / 2 }, { x: last.x + last.width + 50, y: last.y + last.height / 2 });
  const text = await selected(page);
  expect(text).toMatch(/^This makes it useful/);
  expect(text).toMatch(/reshuffle of data\.$/);
  // A second selection starts afresh.
  const heading = await lineAt(page, "Consistent Hashing");
  const y = heading.y + heading.height / 2;
  await drag(page, { x: heading.x + 1, y }, { x: heading.x + heading.width + 30, y });
  expect(await selected(page)).toBe("Chapter 1: Consistent Hashing");
});

test("words selected from beyond the end of their line go to the AI with the text around them", async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.keyboard.press("Meta+j");
  await page.getByRole("combobox", { name: "AI モデル" }).waitFor();
  const box = await lineAt(page, /^Page 1$/);
  const y = box.y + box.height / 2;
  await drag(page, { x: box.x + 1, y }, { x: box.x + box.width + 30, y });
  await page.getByRole("button", { name: "何を指してる？" }).click();
  await expect(page.getByText("テストの返事です。")).toBeVisible();
  const sent = await (await page.request.get("http://127.0.0.1:11435/last-chat")).json();
  expect(sent.messages.at(-1).content).toContain("【Page 1】");
});
