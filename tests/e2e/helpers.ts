import type { Page } from "@playwright/test";

/** Starts from an empty library state and opens a book, at its first page. */
export async function openBook(page: Page, title: "Book with contents" | "Plain book", setup?: Record<string, string>) {
  await page.goto("/");
  await page.evaluate((items) => {
    localStorage.clear();
    for (const [key, value] of Object.entries(items)) localStorage.setItem(key, value);
  }, setup ?? {});
  await page.goto("/");
  await page.getByRole("button", { name: title, exact: true }).click();
  await page.locator(".textLayer span").first().waitFor();
}

export const pageNumber = (page: Page) => page.getByRole("textbox", { name: "ページ番号" });

/** The scrolling area that holds the pages. */
export const pageArea = (page: Page) => page.locator("main .overflow-auto").first();

/** Drags the mouse from one point to another, in small steps, like a hand would. */
export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

/** Selects a piece of text on the page with the mouse. */
export async function selectText(page: Page, text: string | RegExp) {
  const box = await page.locator(".textLayer span", { hasText: text }).first().boundingBox();
  if (!box) throw new Error(`no text ${text} on screen`);
  await drag(page, { x: box.x + 1, y: box.y + box.height / 2 }, { x: box.x + box.width - 1, y: box.y + box.height / 2 });
}

/** The texts the page currently marks with a highlight of this name. */
export function highlighted(page: Page, name: string) {
  return page.evaluate((n) => [...(CSS.highlights.get(n) ?? [])].map((r) => (r as Range).toString()), name);
}
