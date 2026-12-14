import { call, callWithBytes } from "./commands";

/**
 * Copies pictures of several pages at once, as files, the way Finder copies files: pasting them
 * into a chat attaches them all. `pictures` are PNG bytes with their page numbers.
 */
export async function copyPagePictures(pictures: { pageNumber: number; png: Uint8Array }[]): Promise<number> {
  await call("clear_page_pictures", {});
  for (const { pageNumber, png } of pictures) {
    await callWithBytes("save_page_picture", png, { "x-page": String(pageNumber) });
  }
  return call("copy_page_pictures", {});
}
