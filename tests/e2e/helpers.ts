import type { Locator, Page } from "@playwright/test";

/**
 * Starts from an empty library state and opens a book, at its first page.
 * The background preparation (translating and summarizing ahead) is paused unless asked for:
 * the fake AI answers at once, so left running it redraws the screen dozens of times a second,
 * and text typed in bulk into a box that has just appeared can get lost between those redraws.
 * (With a real AI each job takes seconds, and typing one key at a time is never affected.)
 */
export async function openBook(
  page: Page,
  title: "Book with contents" | "Plain book",
  { background = false }: { background?: boolean } = {},
) {
  await page.goto("/");
  await page.evaluate((paused) => {
    localStorage.clear();
    localStorage.setItem("background-ai-paused", String(paused));
  }, !background);
  await page.goto("/");
  await page.getByRole("button", { name: title, exact: true }).click();
  await page.locator(".textLayer span").first().waitFor();
}

export const pageNumber = (page: Page) => page.getByRole("textbox", { name: "ページ番号", exact: true });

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
  const box = await settledBox(page, page.locator(".textLayer span", { hasText: text }).first());
  await drag(page, { x: box.x + 1, y: box.y + box.height / 2 }, { x: box.x + box.width - 1, y: box.y + box.height / 2 });
}

/** The texts the page currently marks with a highlight of this name. */
export function highlighted(page: Page, name: string) {
  return page.evaluate((n) => [...(CSS.highlights.get(n) ?? [])].map((r) => (r as Range).toString()), name);
}

/**
 * Where an element is once it has stopped moving. Pages are fitted to the window again a moment
 * after a column opens or closes, so a position read right away may be stale by the time the
 * mouse gets there.
 */
export async function settledBox(page: Page, locator: Locator) {
  let previous = await locator.boundingBox();
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150);
    const box = await locator.boundingBox();
    if (box && previous && box.x === previous.x && box.y === previous.y && box.width === previous.width) return box;
    previous = box;
  }
  throw new Error("the element kept moving, or is not on screen");
}
