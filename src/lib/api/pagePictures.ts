import { call, callWithBytes } from "./commands";

export type PagePicture = { pageNumber: number; png: Uint8Array };

/**
 * Copies pictures of pages at once, as files, the way Finder copies files: pasting them into a
 * chat attaches them all.
 */
export function copyPagePictures(pictures: PagePicture[]): Promise<number> {
  const copied = inLine.then(async () => {
    await call("clear_page_pictures", {});
    for (const { pageNumber, png } of pictures) {
      await callWithBytes("save_page_picture", png, { "x-page": String(pageNumber) });
    }
    return call("copy_page_pictures", {});
  });
  inLine = copied.catch(() => undefined);
  return copied;
}

// All questions share one folder for their pictures. Two at once (a second question started
// while the first is still saving) would mix their pages, so each waits for the one before.
let inLine: Promise<unknown> = Promise.resolve();
