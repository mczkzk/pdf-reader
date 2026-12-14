import { expect, test } from "@playwright/test";

import { drag, openBook, selectText } from "./helpers";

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
