import type { ActiveMatch } from "@/features/search/useSearch";

import type { PageSearch } from "./PdfPageCanvas";

/** The search to highlight on the pages. */
export type ViewerSearch = {
  query: string;
  active: ActiveMatch | null;
};

/** What one page should highlight, from the search for the whole document. */
export function pageSearch(search: ViewerSearch, pageNumber: number): PageSearch {
  return {
    query: search.query,
    activeIndex: search.active?.pageNumber === pageNumber ? search.active.indexOnPage : null,
    activeKey: search.active?.key ?? 0,
  };
}
