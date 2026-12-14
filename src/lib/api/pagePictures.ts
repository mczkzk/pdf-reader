import { call, callWithBytes } from "./commands";

export type PagePicture = { pageNumber: number; png: Uint8Array };

/**
 * Copies pictures of pages at once, as files, the way Finder copies files: pasting them into a
 * chat attaches them all. With `text`, that is copied along, so one paste brings both.
 */
export async function copyPagePictures(pictures: PagePicture[], text: string | null = null): Promise<number> {
  await call("clear_page_pictures", {});
  for (const { pageNumber, png } of pictures) {
    await callWithBytes("save_page_picture", png, { "x-page": String(pageNumber) });
  }
  return call("copy_page_pictures", { text });
}
