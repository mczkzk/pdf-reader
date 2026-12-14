import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { Button } from "@/components/ui/button";
import { AiPanel } from "@/features/ai/AiPanel";
import { useAiAssistant } from "@/features/ai/useAiAssistant";
import { useTextSelection } from "@/features/ai/useTextSelection";
import { AnnotationListPanel } from "@/features/annotations/AnnotationListPanel";
import { useAnnotations } from "@/features/annotations/useAnnotations";
import { useBookmarks } from "@/features/bookmarks/useBookmarks";
import { LibraryPanel } from "@/features/library/LibraryPanel";
import { useBackup } from "@/features/library/useBackup";
import { useLibrary } from "@/features/library/useLibrary";
import { OutlineTree } from "@/features/outline/OutlineTree";
import { SearchPanel } from "@/features/search/SearchPanel";
import { useSearch } from "@/features/search/useSearch";
import { Sidebar, type SidebarTab } from "@/features/sidebar/Sidebar";
import { ThumbnailPanel } from "@/features/thumbnails/ThumbnailPanel";
import type { HoveredSentence } from "@/features/translation/hover";
import { TranslationPane } from "@/features/translation/TranslationPane";
import { useTranslation } from "@/features/translation/useTranslation";
import { PdfViewer, type PdfViewerHandle } from "@/features/viewer/PdfViewer";
import type { DocumentEntry } from "@/lib/api/documents";
import { sectionTitleAt, type OutlineItem } from "@/lib/pdf/outline";
import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { getPageText } from "@/lib/pdf/textSearch";

function App() {
  const {
    documents,
    error,
    refresh,
    addFromDialog,
    relinkFromDialog,
    removeWithConfirm,
    replaceDocument,
    markRead,
    dismissError,
  } = useLibrary();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = documents.find((doc) => doc.id === selectedId) ?? null;
  const viewerRef = useRef<PdfViewerHandle>(null);
  const backup = useBackup({
    // Closed right away, so the viewer's final save goes out before the restore does.
    beforeRestore: () => flushSync(() => setSelectedId(null)),
    afterRestore: () => void refresh(),
  });
  const [outline, setOutline] = useState<OutlineItem[] | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("library");
  const [searchFocusRequest, setSearchFocusRequest] = useState(0);
  const search = useSearch(pdf, (match) => viewerRef.current?.goToPage(match.pageNumber));
  // Kept here rather than in the viewer, so the sidebar can list them too.
  const annotations = useAnnotations(selected?.fileExists ? selected.id : null);
  const bookmarks = useBookmarks(selected?.fileExists ? selected.id : null);
  // The right side shows one thing at a time: the AI conversation or the translation.
  const [rightPanel, setRightPanel] = useState<"ai" | "translation" | null>(null);
  const togglePanel = useCallback(
    (panel: "ai" | "translation") => setRightPanel((open) => (open === panel ? null : panel)),
    [],
  );
  const aiOpen = rightPanel === "ai";
  const translationOpen = rightPanel === "translation";
  const translation = useTranslation({
    pdf,
    documentId: selected?.fileExists ? selected.id : null,
    currentPage,
    enabled: translationOpen,
  });
  const [hovered, setHovered] = useState<HoveredSentence | null>(null);
  const jumpKey = useRef(0);
  const translationPages = translation.pages;
  // A position under the pointer on a page becomes the sentence it belongs to, if translated.
  const onTextHover = useCallback(
    (pageNumber: number, offset: number | null) => {
      const state = translationPages.get(pageNumber);
      const paragraphs = state && (state.status === "done" || state.status === "translating") ? state.paragraphs : [];
      const sentence =
        offset === null
          ? undefined
          : paragraphs.flatMap((p) => p.sentences).find((s) => offset >= s.start && offset < s.end);
      setHovered((current) => {
        if (!sentence) return current?.from === "page" ? null : current;
        if (current?.pageNumber === pageNumber && current.start === sentence.start) return current;
        return { pageNumber, start: sentence.start, end: sentence.end, from: "page" };
      });
    },
    [translationPages],
  );
  const assistant = useAiAssistant();
  const textSelection = useTextSelection(currentPage);
  const { clear: clearTextSelection } = textSelection;
  useEffect(() => clearTextSelection(), [selectedId, clearTextSelection]);

  // Cmd+F opens search, Cmd+G and Shift+Cmd+G step through the matches, as in other Mac apps.
  const { next: nextMatch, previous: previousMatch } = search;
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || selected === null) return;
      const key = e.key.toLowerCase();
      if (key === "j") {
        e.preventDefault();
        togglePanel("ai");
      } else if (key === "t") {
        e.preventDefault();
        togglePanel("translation");
      } else if (key === "f") {
        e.preventDefault();
        setSidebarTab("search");
        setSearchFocusRequest((n) => n + 1);
      } else if (key === "g") {
        e.preventDefault();
        if (e.shiftKey) previousMatch();
        else nextMatch();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected, nextMatch, previousMatch, togglePanel]);

  // On launch, reopen the book the user was reading. Runs once, after the library first loads.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current || documents.length === 0) return;
    restoredRef.current = true;
    const lastRead = documents[0];
    if (lastRead.lastReadAt !== null && lastRead.fileExists) setSelectedId(lastRead.id);
  }, [documents]);

  async function handleAdd() {
    const added = await addFromDialog();
    if (added) setSelectedId(added.id);
  }

  async function handleLocate(doc: DocumentEntry) {
    const updated = await relinkFromDialog(doc);
    if (updated) setSelectedId(updated.id);
  }

  async function handleRemove(doc: DocumentEntry) {
    // Close the book first, so its last reading position is saved before the entry is deleted
    // rather than after, which would fail.
    const wasSelected = selectedId === doc.id;
    if (wasSelected) setSelectedId(null);
    const removed = await removeWithConfirm(doc);
    if (!removed && wasSelected) setSelectedId(doc.id);
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar
        tab={sidebarTab}
        onTabChange={setSidebarTab}
        documentTabsEnabled={selected !== null}
        search={<SearchPanel search={search} focusRequest={searchFocusRequest} />}
        notes={
          <div className="flex min-h-0 flex-1 flex-col">
            {bookmarks.error && (
              <p role="alert" className="text-destructive px-3 pt-2 text-xs">
                {bookmarks.error}{" "}
                <button type="button" className="underline" onClick={bookmarks.dismissError}>
                  Dismiss
                </button>
              </p>
            )}
            <AnnotationListPanel
              annotations={annotations.all}
              bookmarks={bookmarks.bookmarks}
              sectionTitleAt={(page) => (outline ? sectionTitleAt(outline, page) : null)}
              onSelect={(pageNumber, y) => viewerRef.current?.goToPosition(pageNumber, y)}
              onSelectPage={(n) => viewerRef.current?.goToPage(n)}
              onRemoveBookmark={(b) => void bookmarks.remove(b)}
            />
          </div>
        }
        pages={
          pdf === null ? (
            <p className="text-muted-foreground px-3 pt-2 text-sm">Opening…</p>
          ) : (
            <ThumbnailPanel
              pdf={pdf}
              currentPage={currentPage}
              bookmarkedPages={bookmarks.pages}
              onSelectPage={(n) => viewerRef.current?.goToPage(n)}
            />
          )
        }
        library={
          <LibraryPanel
            documents={documents}
            selectedId={selectedId}
            error={error}
            onSelect={setSelectedId}
            onAdd={() => void handleAdd()}
            onLocate={(doc) => void handleLocate(doc)}
            onRemove={(doc) => void handleRemove(doc)}
            onDismissError={dismissError}
            footer={
              <div className="flex flex-col gap-1 border-t px-1.5 py-1.5">
                {backup.message && (
                  <div
                    role={backup.message.tone === "error" ? "alert" : "status"}
                    className={`rounded-md border p-2 text-xs break-all ${backup.message.tone === "error" ? "text-destructive" : "text-muted-foreground"}`}
                  >
                    {backup.message.text}
                    <button type="button" className="mt-1 block underline" onClick={backup.dismissMessage}>
                      Dismiss
                    </button>
                  </div>
                )}
                <div className="flex gap-1">
                  <Button variant="ghost" size="xs" className="text-muted-foreground flex-1" onClick={() => void backup.backUp()}>
                    Back up…
                  </Button>
                  <Button variant="ghost" size="xs" className="text-muted-foreground flex-1" onClick={() => void backup.restore()}>
                    Restore…
                  </Button>
                </div>
              </div>
            }
          />
        }
        contents={
          <div className="min-h-0 flex-1 overflow-y-auto pt-1">
            {outline === null ? (
              <p className="text-muted-foreground px-3 text-sm">Reading table of contents…</p>
            ) : outline.length === 0 ? (
              <p className="text-muted-foreground px-3 text-sm">This PDF has no table of contents.</p>
            ) : (
              // Keyed by document so open and closed entries are not carried over to another book.
              <OutlineTree
                key={selectedId}
                items={outline}
                currentPage={currentPage}
                onSelectPage={(n) => viewerRef.current?.goToPage(n)}
              />
            )}
          </div>
        }
      />
      <main className="min-w-0 flex-1">
        {selected && !selected.fileExists ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm font-medium">The file for “{selected.title}” was not found.</p>
            <p className="text-muted-foreground max-w-md text-xs break-all">{selected.filePath}</p>
            <p className="text-muted-foreground text-xs">
              If it was moved or renamed, locate it to keep the reading position.
            </p>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void handleLocate(selected)}>
                Locate file…
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void handleRemove(selected)}>
                Remove from library…
              </Button>
            </div>
          </div>
        ) : selected ? (
          <PdfViewer
            // A new file path means a different file to load, even for the same entry.
            key={`${selected.id}:${selected.filePath}`}
            ref={viewerRef}
            document={selected}
            onMetadataSaved={replaceDocument}
            onOutlineChange={setOutline}
            onCurrentPageChange={setCurrentPage}
            onPdfChange={setPdf}
            search={{ query: search.query, active: search.active }}
            annotations={annotations}
            bookmarkedPages={bookmarks.pages}
            onToggleBookmark={(page) => void bookmarks.toggle(page)}
            onProgressSaved={(progress) => markRead(selected.id, progress.lastReadAt)}
            aiOpen={aiOpen}
            onToggleAi={() => togglePanel("ai")}
            translationOpen={translationOpen}
            onToggleTranslation={() => togglePanel("translation")}
            translationLink={translationOpen ? { hovered, onTextHover } : undefined}
          />
        ) : (
          <div className="text-muted-foreground flex h-full items-center justify-center text-sm">
            Choose a PDF from the library, or add one with “Add PDF…”.
          </div>
        )}
      </main>
      {aiOpen && selected && pdf && (
        <AiPanel
          assistant={assistant}
          selection={textSelection.selection}
          onClearSelection={textSelection.clear}
          currentPage={currentPage}
          readPage={(n) => getPageText(pdf, n)}
          onClose={() => setRightPanel(null)}
        />
      )}
      {translationOpen && selected && pdf && (
        <TranslationPane
          pageNumber={currentPage}
          state={translation.pages.get(currentPage)}
          hovered={hovered}
          onHover={setHovered}
          onJump={(sentence) => setHovered({ ...sentence, jumpKey: ++jumpKey.current })}
          onRetranslate={() => translation.retranslate(currentPage)}
          onRetry={() => translation.retry(currentPage)}
          onClose={() => setRightPanel(null)}
        />
      )}
    </div>
  );
}

export default App;
