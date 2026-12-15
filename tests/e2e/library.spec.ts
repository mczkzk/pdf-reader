import { expect, test } from "@playwright/test";

import { pageNumber } from "./helpers";

const setDialog = (page: import("@playwright/test").Page, answers: { nextPick?: string; confirmAnswer?: boolean }) =>
  page.evaluate((a) => Object.assign(window, a), answers);

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("background-ai-paused", "true");
  });
  await page.goto("/");
});

test("a PDF picked in the dialog is added and opened", async ({ page }) => {
  await setDialog(page, { nextPick: "/books/New arrival.pdf" });
  await page.getByRole("button", { name: "PDF を追加…" }).click();
  await expect(page.getByRole("button", { name: "New arrival", exact: true })).toBeVisible();
  await expect(pageNumber(page)).toHaveValue("1");
});

test("a PDF dropped on the window is added and opened, and the window says so while it is held over it", async ({ page }) => {
  type Harness = { dragFiles: (type: "enter" | "drop" | "leave", paths?: string[]) => void };
  const dragFiles = (type: "enter" | "drop" | "leave", paths: string[] = []) =>
    page.evaluate(([t, p]) => (window as unknown as Harness).dragFiles(t, p), [type, paths] as const);
  const hint = page.getByRole("status").filter({ hasText: "ここに置くと" });

  await dragFiles("enter", ["/books/dropped.pdf"]);
  await expect(hint).toBeVisible();
  await dragFiles("leave");
  await expect(hint).toHaveCount(0);

  await dragFiles("enter", ["/books/dropped.pdf"]);
  await dragFiles("drop", ["/books/dropped.pdf"]);
  await expect(hint).toHaveCount(0);
  await expect(page.getByRole("button", { name: "dropped", exact: true })).toBeVisible();
  await expect(pageNumber(page)).toHaveValue("1");

  // Something that is not a PDF is refused, and the reader is told why, also with the list closed.
  await page.keyboard.press("Meta+\\");
  await dragFiles("drop", ["/books/notes.txt"]);
  await expect(page.getByText("/books/notes.txt は PDF ファイルではありません")).toBeVisible();
});

test("a PDF opened with the app from Finder is added and opened, at launch and while running", async ({ page }) => {
  type Harness = { openedFiles: string[]; sendAppEvent: (name: string) => void };
  // Opened while the app is running: the app is told, and takes the file.
  await page.evaluate(() => {
    const harness = window as unknown as Harness;
    harness.openedFiles = ["/books/from-finder.pdf"];
    harness.sendAppEvent("files-opened");
  });
  await expect(page.getByRole("button", { name: "from-finder", exact: true })).toBeVisible();
  await expect(pageNumber(page)).toHaveValue("1");

  // The app started by opening a file: the file is waiting before the window is up.
  await page.addInitScript(() => Object.assign(window, { openedFiles: ["/books/at-launch.pdf"] }));
  await page.reload();
  await expect(page.getByRole("button", { name: "at-launch", exact: true })).toBeVisible();
  await expect(page.locator(".textLayer span").first()).toBeVisible();
});

test("a failure is explained in Japanese", async ({ page }) => {
  // Pointing the missing book at a file another entry already uses is refused.
  await page.getByRole("button", { name: "ファイルが見つかりません Moved book" }).click();
  await expect(page.getByText("「Moved book」のファイルが見つかりません。")).toBeVisible();
  await setDialog(page, { nextPick: "/books/plain.pdf" });
  await page.getByRole("button", { name: "ファイルの場所を指定…" }).click();
  await expect(page.getByRole("alert")).toContainText("すでに別の本として本棚にあります");
});

test("a moved file is taken back without asking; a different PDF only after a warning", async ({ page }) => {
  const missing = page.getByText("「Moved book」のファイルが見つかりません。");
  const lastConfirm = () => page.evaluate(() => (window as unknown as { lastConfirm?: { title: string } }).lastConfirm?.title);
  await page.getByRole("button", { name: "ファイルが見つかりません Moved book" }).click();
  await expect(missing).toBeVisible();

  // Another PDF: the reader is warned, and saying no leaves the book as it was.
  await setDialog(page, { nextPick: "/books/another.pdf", confirmAnswer: false });
  await page.getByRole("button", { name: "ファイルの場所を指定…" }).click();
  await expect.poll(lastConfirm).toBe("「Moved book」をこのファイルに付け替えますか？");
  await expect(missing).toBeVisible();

  // The same file in a new folder: no question, the book opens.
  await page.evaluate(() => delete (window as unknown as { lastConfirm?: unknown }).lastConfirm);
  await setDialog(page, { nextPick: "/new/moved.pdf" });
  await page.getByRole("button", { name: "ファイルの場所を指定…" }).click();
  await expect(missing).toHaveCount(0);
  await expect(pageNumber(page)).toHaveValue("1");
  expect(await lastConfirm()).toBeUndefined();
});

test("removing a book asks first, then takes it off the list", async ({ page }) => {
  await setDialog(page, { confirmAnswer: true });
  await page.getByRole("button", { name: "Plain book", exact: true }).hover();
  await page.getByRole("button", { name: "「Plain book」の操作" }).click();
  await page.getByRole("menuitem", { name: "本棚から削除…" }).click();
  await expect(page.getByRole("button", { name: "Plain book", exact: true })).toHaveCount(0);
});

test("the library is backed up by itself into a folder chosen once, also after a restart", async ({ page }) => {
  await setDialog(page, { nextPick: "/Volumes/Disk/backups" });
  await page.getByRole("button", { name: "自動バックアップを始める…" }).click();
  const bar = page.getByRole("region", { name: "バックアップ" });
  // The folder by its own name; where it is in full on hover.
  await expect(bar).toContainText("backups");
  await expect(bar.getByTitle("/Volumes/Disk/backups")).toBeVisible();
  // The time shown is when the backup was last made sure of, not when its file was last
  // written: an unchanged library is not written again, and an old time reads as "stopped".
  await expect(bar.getByRole("status")).toContainText(/自動バックアップ済み \(今日 \d+:\d+ 確認\)/);

  // The folder is remembered: the next start backs up without being asked, and the time shown
  // is that backup's, not the one before.
  const lastBackup = () => page.evaluate(() => localStorage.getItem("auto-backup-last"));
  const before = await lastBackup();
  await page.goto("/");
  await expect(bar.getByRole("status")).toContainText("自動バックアップ済み (今日");
  await expect.poll(lastBackup).not.toBe(before);
  expect(await page.evaluate(() => (window as unknown as { calls: string[] }).calls)).toContain("auto_backup");

  await bar.getByRole("button", { name: "バックアップの操作" }).click();
  await page.getByRole("menuitem", { name: "自動バックアップをやめる" }).click();
  await expect(page.getByRole("button", { name: "自動バックアップを始める…" })).toBeVisible();
});

test("the backup folder is kept beside the library, not in the window's own storage", async ({ page }) => {
  const bar = page.getByRole("region", { name: "バックアップ" });
  // Everything the window itself remembers is gone, as when the built app is started after the
  // app run while developing (or the other way round): each has its own. The settings file
  // (which the test harness keeps under "settings-file") is shared.
  const startAsAnotherBuild = async (keep: string[] = []) => {
    await page.evaluate((kept) => {
      for (const key of Object.keys(localStorage)) if (!["settings-file", "store", ...kept].includes(key)) localStorage.removeItem(key);
    }, keep);
    await page.goto("/");
  };

  await setDialog(page, { nextPick: "/Volumes/Disk/backups" });
  await page.getByRole("button", { name: "自動バックアップを始める…" }).click();
  await expect(bar.getByTitle("/Volumes/Disk/backups")).toBeVisible();

  // Backups were silently off in the other build.
  await startAsAnotherBuild();
  await expect(bar.getByTitle("/Volumes/Disk/backups")).toBeVisible();
  await expect(bar.getByRole("status")).toContainText("自動バックアップ済み (今日");

  // Turned off in one, it is off in the other too, though that one still remembers the folder.
  const remembered = await page.evaluate(() => localStorage.getItem("auto-backup-folder"));
  await bar.getByRole("button", { name: "バックアップの操作" }).click();
  await page.getByRole("menuitem", { name: "自動バックアップをやめる" }).click();
  await page.evaluate((folder) => localStorage.setItem("auto-backup-folder", folder!), remembered);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "自動バックアップを始める…" })).toBeVisible();
});

test("a backup folder chosen before the settings file existed is carried over to it", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("auto-backup-folder", "/Volumes/Disk/old-choice"));
  await page.goto("/");
  const bar = page.getByRole("region", { name: "バックアップ" });
  await expect(bar.getByTitle("/Volumes/Disk/old-choice")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("settings-file") ?? "{}").autoBackup?.folder))
    .toBe("/Volumes/Disk/old-choice");
});

test("a backup folder on a disk that is not connected is waited for, not given up", async ({ page }) => {
  await setDialog(page, { nextPick: "/Volumes/Unplugged/backups" });
  await page.getByRole("button", { name: "自動バックアップを始める…" }).click();
  await expect(page.getByRole("region", { name: "バックアップ" }).getByRole("status")).toContainText("保存先が見つかりません");
});

test("each book shows its first page as a small cover, also books that were never opened", async ({ page }) => {
  await page.getByRole("button", { name: "Book with contents", exact: true }).click();
  const row = (title: string) => page.getByRole("listitem").filter({ hasText: title });
  // The open book's cover comes from the PDF that is already loaded.
  await expect(row("Book with contents").locator("img")).toBeVisible();
  // The others are drawn one by one in the background; a book whose file is gone has none.
  await expect(row("Plain book").locator("img")).toBeVisible({ timeout: 15_000 });
  await expect(row("Moved book").locator("img")).toHaveCount(0);
  await expect(row("Moved book").getByRole("button", { name: "ファイルが見つかりません Moved book" })).toBeVisible();

  // Kept: nothing is drawn again after a restart.
  await page.goto("/");
  await expect(row("Plain book").locator("img")).toBeVisible();
});

test("a book named after its file takes the title and author written inside the PDF", async ({ page }) => {
  await setDialog(page, { nextPick: "/books/pub-978-4-00000-000-0e.pdf" });
  await page.getByRole("button", { name: "PDF を追加…" }).click();
  const row = page.getByRole("listitem").filter({ hasText: "The Real Title" });
  await expect(row).toBeVisible();
  await expect(row).toContainText("A. Writer");
  // The file's own name stays in sight, under the title.
  await expect(row).toContainText("pub-978-4-00000-000-0e.pdf");
});
