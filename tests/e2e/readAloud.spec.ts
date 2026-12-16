import { expect, test, type Page } from "@playwright/test";

import { highlighted, openBook, pageNumber } from "./helpers";

// The Mac's voice is replaced by a stand-in that notes what it is asked to say and "finishes"
// each sentence after a moment (or never, when a test needs the reading to stay where it is).
async function fakeVoice(page: Page, { finishes }: { finishes: boolean }) {
  await page.addInitScript((finishes) => {
    const said: { text: string; lang: string; rate: number; volume: number }[] = [];
    let current: SpeechSynthesisUtterance | null = null;
    const voice = {
      speaking: false,
      speak(utterance: SpeechSynthesisUtterance) {
        said.push({ text: utterance.text, lang: utterance.lang, rate: utterance.rate, volume: utterance.volume });
        current = utterance;
        voice.speaking = true;
        if (!finishes) return;
        setTimeout(() => {
          if (current !== utterance) return;
          voice.speaking = false;
          utterance.onend?.(new Event("end") as SpeechSynthesisEvent);
        }, 40);
      },
      cancel() {
        current = null;
        voice.speaking = false;
      },
    };
    Object.defineProperty(window, "speechSynthesis", { value: voice, configurable: true });
    Object.assign(window, { said });
  }, finishes);
}
const last = async (page: Page) => (await said(page)).slice(-1)[0];
const said = (page: Page) => page.evaluate(() => (window as unknown as { said: { text: string; lang: string; rate: number; volume: number }[] }).said);

test("the page is read aloud sentence by sentence, each marked on the page, and the next page follows", async ({ page }) => {
  await fakeVoice(page, { finishes: true });
  await page.goto("/");
  await openBook(page, "Plain book");
  await page.getByRole("button", { name: "1 ページずつ" }).click();
  await page.getByRole("button", { name: "読み上げる" }).click();
  // In English, with an English voice, in the order of the page.
  await expect.poll(async () => (await said(page)).length).toBeGreaterThan(2);
  const first = await said(page);
  expect(first[0].text).toContain("Chapter 1");
  expect(first[1]).toMatchObject({ text: "Design questions like this are open-ended.", lang: "en-US", rate: 1 });
  // At the end of the page the book is turned and the reading goes on.
  await expect(pageNumber(page)).toHaveValue("2", { timeout: 15_000 });
  // The buttons for it float over the page; the toolbar keeps its one button, which now stops.
  await expect(page.getByRole("group", { name: "読み上げ" })).toBeVisible();
  await page.getByRole("button", { name: "読み上げをやめる" }).click();
  await expect(page.getByRole("button", { name: "読み上げる" })).toBeVisible();
  await expect(page.getByRole("group", { name: "読み上げ" })).toHaveCount(0);
  const count = (await said(page)).length;
  await page.waitForTimeout(300);
  expect((await said(page)).length).toBe(count);
});

test("reading can be paused, moved by a sentence and made slower, and the sentence read is marked", async ({ page }) => {
  await fakeVoice(page, { finishes: false });
  await page.goto("/");
  await openBook(page, "Plain book");
  // Nothing in the toolbar moves when the reading starts, also in a narrow window.
  await page.setViewportSize({ width: 1000, height: 800 });
  const modes = page.getByRole("group", { name: "ページの並べ方" });
  const before = await modes.boundingBox();
  await page.getByRole("button", { name: "読み上げる" }).click();
  await expect.poll(async () => (await said(page)).length).toBe(1);
  expect(await modes.boundingBox()).toEqual(before);
  await page.getByRole("button", { name: "次の文" }).click();
  await expect.poll(async () => (await last(page))?.text).toBe("Design questions like this are open-ended.");
  await expect.poll(() => highlighted(page, "translation-hover")).toEqual(["Design questions like this are open-ended."]);

  // Paused, the same sentence is read again from its start when going on.
  await page.getByRole("button", { name: "読み上げを一時停止" }).click();
  await page.getByRole("button", { name: "読み上げを続ける" }).click();
  await expect.poll(async () => (await said(page)).length).toBe(3);
  expect((await last(page))?.text).toBe("Design questions like this are open-ended.");

  // The speed is heard at once and remembered.
  await page.getByRole("combobox", { name: "読み上げの速さ" }).selectOption("0.7");
  await expect.poll(async () => (await last(page))?.rate).toBeCloseTo(0.7);
  // So is the loudness.
  await page.getByRole("slider", { name: "読み上げの音量" }).fill("0.4");
  await expect.poll(async () => (await last(page))?.volume).toBeCloseTo(0.4);
  await page.getByRole("button", { name: "前の文" }).click();
  await expect.poll(async () => (await last(page))?.text).toContain("Chapter 1");
  // (Not `openBook`, which starts from nothing remembered.)
  await page.goto("/");
  await page.getByRole("button", { name: "Plain book", exact: true }).click();
  await page.locator(".textLayer span").first().waitFor();
  await page.getByRole("button", { name: "読み上げる" }).click();
  await expect.poll(async () => (await last(page))?.rate).toBeCloseTo(0.7);
});

test("with words selected, only they are read", async ({ page }) => {
  await fakeVoice(page, { finishes: true });
  await page.goto("/");
  await openBook(page, "Plain book");
  await page.evaluate(() => {
    const span = [...document.querySelectorAll("main .textLayer span")].find((s) => s.textContent?.includes("Consistent"))!;
    const range = document.createRange();
    range.selectNodeContents(span);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  });
  await page.getByRole("button", { name: "読み上げる" }).click();
  await expect(page.getByRole("button", { name: "読み上げる" })).toBeVisible();
  const all = await said(page);
  expect(all).toHaveLength(1);
  expect(all[0].text).toContain("Consistent");
});

test("reading starts at what is in sight, and a click on a sentence goes on from there", async ({ page }) => {
  await fakeVoice(page, { finishes: false });
  await page.goto("/");
  await openBook(page, "Plain book");
  // The top of the page is scrolled away: the reading starts below it.
  const second = page.locator("main .textLayer span", { hasText: "This makes it useful" }).first();
  await second.evaluate((el) => {
    const area = el.closest(".overflow-auto")!;
    area.scrollTop += el.getBoundingClientRect().top - area.getBoundingClientRect().top - 8;
  });
  await page.getByRole("button", { name: "読み上げる" }).click();
  await expect.poll(async () => (await last(page))?.text).toContain("This makes it useful");
  expect(await said(page)).toHaveLength(1);

  // A click on another sentence, further down or back up.
  await page.locator("main .textLayer span", { hasText: "In this chapter we look" }).first().click();
  await expect.poll(async () => (await last(page))?.text).toContain("In this chapter we look");
  await expect.poll(() => highlighted(page, "translation-hover").then((h) => h[0])).toContain("In this chapter we look");
});

test("a click at the very end of a sentence reads that sentence, and one beside the words changes nothing", async ({ page }) => {
  await fakeVoice(page, { finishes: false });
  await page.goto("/");
  await openBook(page, "Plain book");
  await page.getByRole("button", { name: "読み上げる" }).click();
  await expect.poll(async () => (await said(page)).length).toBe(1);
  // The right half of the last character: the voice fell silent while the buttons said it was reading.
  const end = await page.locator("main .textLayer span", { hasText: "reshuffle of data." }).first().boundingBox();
  await page.mouse.click(end!.x + end!.width - 1, end!.y + end!.height / 2);
  await expect.poll(async () => (await last(page))?.text).toContain("reshuffle of data.");
  const speaking = () => page.evaluate(() => window.speechSynthesis.speaking);
  expect(await speaking()).toBe(true);

  await page.locator("main .textLayer").first().click({ position: { x: 5, y: 5 } });
  await page.waitForTimeout(300);
  expect(await speaking()).toBe(true);
  expect((await last(page))?.text).toContain("reshuffle of data.");
});

test("a translation saved as one long sentence stays marked while its parts are read", async ({ page }) => {
  // Saved before lists were split into items: the mark went out after the first item.
  await fakeVoice(page, { finishes: false });
  await page.goto("/");
  await openBook(page, "Plain book");
  await page.keyboard.press("Meta+t");
  const pane = page.locator("aside", { has: page.getByRole("separator", { name: "翻訳の幅を変える" }) });
  await expect(pane.locator("dl[aria-label='英語の表現']").first()).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("store")!);
    const { data } = store.translations.find((t: { pageNumber: number }) => t.pageNumber === 1);
    const sentences = data.paragraphs[1].sentences;
    data.paragraphs[1].sentences = [{ ...sentences[0], end: sentences[sentences.length - 1].end, translation: "まとめた訳。" }];
    localStorage.setItem("store", JSON.stringify(store));
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Plain book", exact: true }).click();
  const joined = pane.getByText("まとめた訳。");
  await expect(joined).toBeVisible();
  await page.getByRole("button", { name: "読み上げる" }).click();
  for (const text of ["open-ended", "special kind"]) {
    await page.getByRole("button", { name: "次の文" }).click();
    await expect.poll(async () => (await last(page))?.text).toContain(text);
    await expect(joined).toHaveClass(/bg-blue-500/);
  }
});
