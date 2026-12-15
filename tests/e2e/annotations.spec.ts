import { expect, test } from "@playwright/test";

import { drag, openBook, pageArea, selectText, settledBox } from "./helpers";

const stored = (page: import("@playwright/test").Page) =>
  page.evaluate(() => (JSON.parse(localStorage.getItem("store") ?? "{}").annotations ?? []) as { kind: string; text: string | null; data: { points?: unknown[] } }[]);

test.beforeEach(async ({ page }) => {
  await openBook(page, "Book with contents");
  await page.getByRole("button", { name: "1 ページずつ" }).click();
});

test("the marker colors the text selected with the mouse", async ({ page }) => {
  await page.keyboard.press("h");
  await selectText(page, /^Page 1$/);
  await expect.poll(async () => (await stored(page)).map((a) => [a.kind, a.text])).toEqual([["highlight", "Page 1"]]);
});

test("the pen draws, the eraser removes, and undo brings it back", async ({ page }) => {
  const box = (await page.locator("main canvas").first().boundingBox())!;
  await page.keyboard.press("p");
  await drag(page, { x: box.x + 100, y: box.y + 500 }, { x: box.x + 300, y: box.y + 560 });
  await expect.poll(async () => (await stored(page)).filter((a) => a.kind === "ink").map((a) => (a.data.points?.length ?? 0) > 5)).toEqual([true]);

  await page.keyboard.press("e");
  await drag(page, { x: box.x + 200, y: box.y + 450 }, { x: box.x + 200, y: box.y + 650 });
  await expect.poll(async () => (await stored(page)).length).toBe(0);

  await page.getByRole("button", { name: "取り消す" }).click();
  await expect.poll(async () => (await stored(page)).length).toBe(1);
});

test("switching tools does not move the toolbar", async ({ page }) => {
  const tools = page.getByRole("group", { name: "道具" });
  const before = (await tools.boundingBox())!.x;
  for (const key of ["h", "p", "n", "e", "v"]) {
    await page.keyboard.press(key);
    expect((await tools.boundingBox())!.x).toBe(before);
  }
});

test("a sticky note stays where it is placed, opens to write in, and another can be placed after it", async ({ page }) => {
  await page.getByRole("button", { name: "付箋 (ページをクリックして貼る)" }).click();
  const box = await settledBox(page, page.locator("main canvas").first());
  await page.mouse.click(box.x + 120, box.y + 160);
  await page.getByRole("textbox", { name: "付箋" }).pressSequentially("一つ目");
  await page.getByRole("button", { name: "完了" }).click();
  await expect(page.getByRole("button", { name: "付箋: 一つ目" })).toBeVisible();

  await page.mouse.click(box.x + 300, box.y + 300);
  await page.getByRole("textbox", { name: "付箋" }).pressSequentially("二つ目");
  await page.getByRole("button", { name: "完了" }).click();
  await expect(page.getByRole("button", { name: "付箋: 二つ目" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a note being written is kept when its page is scrolled out of sight", async ({ page }) => {
  await page.getByRole("button", { name: "縦に続けて" }).click();
  await page.getByRole("button", { name: "付箋 (ページをクリックして貼る)" }).click();
  const box = await settledBox(page, page.locator('[data-page="1"] canvas'));
  await page.mouse.click(box.x + 120, box.y + 160);
  await page.getByRole("textbox", { name: "付箋" }).pressSequentially("あとで読み直す");

  // Far enough that page 1 is no longer kept on screen, without closing the note first.
  await pageArea(page).evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(page.locator('[data-page="1"]')).toHaveCount(0);
  await pageArea(page).evaluate((el) => el.scrollTo({ top: 0 }));

  await expect(page.getByRole("button", { name: "付箋: あとで読み直す" })).toBeVisible();
});
