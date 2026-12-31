import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { flushSync } from "react-dom";
import { Languages, MessageCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { AiPanel } from "@/features/ai/AiPanel";
import { useAiAssistant } from "@/features/ai/useAiAssistant";
import { useTextSelection } from "@/features/ai/useTextSelection";
import { AnnotationListPanel } from "@/features/annotations/AnnotationListPanel";
import { AskSection } from "@/features/ask/AskSection";
import { MAX_PICTURES, type Capture } from "@/features/ask/services";
import { useAnnotations } from "@/features/annotations/useAnnotations";
import { useBookmarks } from "@/features/bookmarks/useBookmarks";
import { LibraryPanel } from "@/features/library/LibraryPanel";
import { BackupBar } from "@/features/library/BackupBar";
import { useAutoBackup } from "@/features/library/useAutoBackup";
import { useCovers } from "@/features/library/useCovers";
import { useBackup } from "@/features/library/useBackup";
import { useLibrary } from "@/features/library/useLibrary";
import { ChapterSummary } from "@/features/outline/ChapterSummary";
import { OutlineTree } from "@/features/outline/OutlineTree";
import { SearchPanel } from "@/features/search/SearchPanel";
import { useSearch } from "@/features/search/useSearch";
import { Sidebar, type SidebarTab } from "@/features/sidebar/Sidebar";
import { ThumbnailPanel } from "@/features/thumbnails/ThumbnailPanel";
import type { HoveredSentence } from "@/features/translation/hover";
import { PanelColumn } from "@/components/layout/PanelColumn";
import { TranslationPane } from "@/features/translation/TranslationPane";
import { useBookWorker } from "@/features/prep/useBookWorker";
import { WorkerStatus } from "@/features/prep/WorkerStatus";
import { ReadAloudButton, ReadAloudPlayer } from "@/features/speech/ReadAloudControls";
import { useReadAloud } from "@/features/speech/useReadAloud";
import { PdfViewer, type PdfViewerHandle } from "@/features/viewer/PdfViewer";
import type { Bookmark } from "@/lib/api/bookmarks";
import { watchKindleTranslating } from "@/lib/api/kindle";
import { watchIncomingFiles } from "@/lib/api/incomingFiles";
import { setDocumentLanguage, type BookLanguage, type DocumentEntry } from "@/lib/api/documents";
import type { ReadingProgress } from "@/lib/api/readingProgress";
import { useRememberedToggle } from "@/lib/useRememberedToggle";
import { chapterAt, sectionTitleAt, type OutlineItem } from "@/lib/pdf/outline";
import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { pagePicture } from "@/lib/pdf/pagePicture";
import { getPageText } from "@/lib/pdf/textSearch";

// What the pages get while the search tab is not the one in use: its marks would be left all
// over the page with nothing in sight to say where they come from.
const NO_SEARCH = { query: "", active: null };

function App() {
  const {
    documents,
    error,
    refresh,
    addFromDialog,
    addPaths,
    relinkFromDialog,
    removeWithConfirm,
    openKindle,
    replaceDocument,
    markRead,
    dismissError,
  } = useLibrary();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = documents.find((doc) => doc.id === selectedId) ?? null;
  const viewerRef = useRef<PdfViewerHandle>(null);
  // Counts the times a book was pointed at a file, see the viewer's key.
  const [fileVersion, setFileVersion] = useState(0);
  const covers = useCovers(documents);
  const backup = useBackup({
    // Closed right away, so the viewer's final save goes out before the restore does.
    beforeRestore: () => flushSync(() => setSelectedId(null)),
    afterRestore: () => {
      void refresh();
      void covers.reload();
    },
  });
  const autoBackup = useAutoBackup();
  const [outline, setOutline] = useState<OutlineItem[] | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  // The pages on screen together: one, or the two of an open book. Kept as it is when the same
  // pages are reported again, so what follows it is not redone.
  const [shownPages, setShownPages] = useState<number[]>([1]);
  const showPages = useCallback(
    (pages: number[]) => setShownPages((current) => (current.join() === pages.join() ? current : pages)),
    [],
  );
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("library");
  const [searchFocusRequest, setSearchFocusRequest] = useState(0);
  const search = useSearch(pdf, (match) => viewerRef.current?.goToPage(match.pageNumber));
  // Kept here rather than in the viewer, so the sidebar can list them too.
  const annotations = useAnnotations(selected?.fileExists ? selected.id : null);
  const bookmarks = useBookmarks(selected?.fileExists ? selected.id : null);
  // The window is up to four columns side by side: the left pane, the page, the translation and
  // the AI. Each opens and closes on its own, and is remembered for the next launch.
  const [leftOpen, toggleLeft] = useRememberedToggle("sidebar-open", true);
  const [translationOpen, toggleTranslation] = useRememberedToggle("translation-open", false);
  const [aiOpen, toggleAi] = useRememberedToggle("ai-open", false);
  const assistantWritingRef = useRef(false);
  const [kindleTranslating, setKindleTranslating] = useState(false);
  useEffect(() => watchKindleTranslating(setKindleTranslating), []);
  const translation = useBookWorker({
    pdf,
    documentId: selected?.fileExists ? selected.id : null,
    bookLanguage: selected?.language ?? null,
    translateEveryPage: selected?.language === "english" && selected.languageByReader,
    outline,
    shownPages,
    translationOpen,
    isChatBusy: () => assistantWritingRef.current,
    kindleTranslating,
  });
  // The chapter being read, for its summary beside the table of contents.
  const chapter = useMemo(
    () => (outline && pdf ? chapterAt(outline, currentPage, pdf.numPages) : null),
    [outline, pdf, currentPage],
  );
  const [hovered, setHovered] = useState<HoveredSentence | null>(null);
  const jumpKey = useRef(0);
  // Read through a ref, so the pages keep one listener while translations arrive.
  const translationPages = useRef(translation.pages);
  translationPages.current = translation.pages;
  // A position under the pointer on a page becomes the sentence it belongs to, if translated.
  const onTextHover = useCallback(
    (pageNumber: number, offset: number | null) => {
      const state = translationPages.current.get(pageNumber);
      const paragraphs =
        state?.status === "done" ? state.data.paragraphs : state?.status === "translating" ? state.paragraphs : [];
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
    [],
  );
  const jumpToSentence = useCallback(
    (sentence: HoveredSentence) => setHovered({ ...sentence, jumpKey: ++jumpKey.current }),
    [],
  );
  const goToPage = useCallback((pageNumber: number) => viewerRef.current?.goToPage(pageNumber), []);
  // Reading aloud moves on page by page, which is not a jump to come back from.
  const turnToPage = useCallback((pageNumber: number) => viewerRef.current?.turnToPage(pageNumber), []);
  const readAloud = useReadAloud({ pdf, currentPage, goToPage: turnToPage });
  // The sentence being read aloud is marked like one pointed at, and comes first: it is what
  // the reader is following.
  const marked = readAloud.spoken ?? hovered;
  // Made again only when the buttons change, not with every sentence read: the viewer it is
  // handed to is costly to draw.
  const { status: readStatus, error: readError, start: startReading, stop: stopReading, jumpTo } = readAloud;
  const { rate: readRate, volume: readVolume, pause, resume, skip, setRate, setVolume } = readAloud;
  const readAloudPlayer = useMemo(
    () => (
      <ReadAloudPlayer
        readAloud={{ status: readStatus, rate: readRate, volume: readVolume, pause, resume, skip, setRate, setVolume, stop: stopReading }}
      />
    ),
    [readStatus, readRate, readVolume, pause, resume, skip, setRate, setVolume, stopReading],
  );
  const readAloudButton = useMemo(
    () => <ReadAloudButton readAloud={{ status: readStatus, error: readError, start: startReading, stop: stopReading }} />,
    [readStatus, readError, startReading, stopReading],
  );
  // A click on a translated sentence shows it on the page, and while reading aloud also goes
  // on from it.
  const jumpOrRead = useCallback(
    (sentence: HoveredSentence) => {
      jumpToSentence(sentence);
      if (readStatus !== "idle") jumpTo(sentence.pageNumber, sentence.start);
    },
    [jumpToSentence, readStatus, jumpTo],
  );
  const goToPosition = useCallback((pageNumber: number, y: number) => viewerRef.current?.goToPosition(pageNumber, y), []);
  const { toggle: toggleBookmark, remove: removeBookmark } = bookmarks;
  const onToggleBookmark = useCallback((pageNumber: number) => void toggleBookmark(pageNumber), [toggleBookmark]);
  const onRemoveBookmark = useCallback((bookmark: Bookmark) => void removeBookmark(bookmark), [removeBookmark]);
  const onProgressSaved = useCallback(
    (progress: ReadingProgress) => selectedId !== null && markRead(selectedId, progress.lastReadAt),
    [selectedId, markRead],
  );
  // A part of a page framed to ask an outside AI about. Framing one opens the AI column, where
  // the questions are.
  const [captures, setCaptures] = useState<Capture[]>([]);
  const removeCapture = useCallback(
    (which: Capture | null) => setCaptures((all) => (which ? all.filter((c) => c !== which) : [])),
    [],
  );
  const onCapture = useCallback(
    (captured: Capture) => {
      // Each new one is added to those before, up to as many pictures as a chat takes.
      setCaptures((all) => (all.length < MAX_PICTURES ? [...all, captured] : all));
      if (!aiOpen) toggleAi();
    },
    [aiOpen, toggleAi],
  );
  const startCapture = useCallback(() => viewerRef.current?.startCapture(), []);
  const stopCapture = useCallback(() => viewerRef.current?.stopCapture(), []);
  const [capturing, setCapturing] = useState(false);
  useEffect(() => setCaptures([]), [selectedId]);
  const sectionTitle = useCallback((page: number) => (outline ? sectionTitleAt(outline, page) : null), [outline]);
  const assistant = useAiAssistant();
  assistantWritingRef.current = assistant.writing;
  // A conversation is about one book: its questions carry pages of that book, which would be
  // sent along with a question about the next one.
  const { clear: clearConversation } = assistant;
  useEffect(() => clearConversation(), [selectedId, clearConversation]);
  const textSelection = useTextSelection();
  const { clear: clearTextSelection } = textSelection;
  useEffect(() => clearTextSelection(), [selectedId, clearTextSelection]);

  // Shortcuts for the columns (Cmd+\, T, J) and for search: Cmd+F opens it, Cmd+G and
  // Shift+Cmd+G step through the matches, as in other Mac apps.
  const { next: nextMatch, previous: previousMatch } = search;
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || selected === null) return;
      const key = e.key.toLowerCase();
      if (key === "\\") {
        e.preventDefault();
        toggleLeft();
      } else if (key === "j") {
        e.preventDefault();
        toggleAi();
      } else if (key === "t") {
        e.preventDefault();
        toggleTranslation();
      } else if (key === "f") {
        e.preventDefault();
        if (!leftOpen) toggleLeft();
        setSidebarTab("search");
        setSearchFocusRequest((n) => n + 1);
      } else if (key === "g") {
        e.preventDefault();
        // The marks on the page belong to the search tab, so stepping through them shows it.
        setSidebarTab("search");
        if (e.shiftKey) previousMatch();
        else nextMatch();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected, nextMatch, previousMatch, toggleLeft, toggleTranslation, toggleAi, leftOpen]);

  // On launch, reopen the book the user was reading. Runs once, after the library first loads.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current || documents.length === 0) return;
    restoredRef.current = true;
    const lastRead = documents[0];
    if (lastRead.lastReadAt !== null && lastRead.fileExists) setSelectedId(lastRead.id);
  }, [documents]);

  // PDFs given to the app from outside (opened with it from Finder, dropped on the window) are
  // added like picked ones, and the last one is opened.
  const [filesOverWindow, setFilesOverWindow] = useState(false);
  const showLibraryRef = useRef(() => {});
  showLibraryRef.current = () => {
    setSidebarTab("library");
    if (!leftOpen) toggleLeft();
  };
  useEffect(
    () =>
      watchIncomingFiles({
        onHover: setFilesOverWindow,
        onFiles: (paths) =>
          void addPaths(paths).then((added) => {
            // The file asked for is opened, not the book read last, also right at launch.
            restoredRef.current = true;
            if (added) setSelectedId(added.id);
            // What could not be added is said in the library tab.
            else showLibraryRef.current();
          }),
      }),
    [addPaths],
  );

  async function handleAdd() {
    const added = await addFromDialog();
    if (added) setSelectedId(added.id);
  }

  async function handleLocate(doc: DocumentEntry) {
    const updated = await relinkFromDialog(doc);
    if (!updated) return;
    setFileVersion((version) => version + 1);
    covers.forget(updated.id);
    setSelectedId(updated.id);
  }

  // The reader's word on the language of the book that is open. The background work starts
  // over with it.
  const setSelectedLanguage = useCallback(
    (language: BookLanguage) => {
      if (selectedId === null) return;
      setDocumentLanguage(selectedId, language, true).then(replaceDocument, (e) => console.error("Could not save the book's language", e));
    },
    [selectedId, replaceDocument],
  );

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
      {/* While files are held over the window: says that letting go here adds them. */}
      {filesOverWindow && (
        <div
          role="status"
          className="bg-background/80 pointer-events-none fixed inset-0 z-50 flex items-center justify-center backdrop-blur-sm"
        >
          <p className="border-foreground/40 rounded-xl border-2 border-dashed px-8 py-6 text-sm font-medium">
            ここに置くと、PDF を本棚に追加して開きます
          </p>
        </div>
      )}
      {/* With no book open the library is the only thing to show, so the sidebar stays open. */}
      <Sidebar
          open={leftOpen || selected === null}
          onToggle={selected === null ? undefined : toggleLeft}
          tab={sidebarTab}
          onTabChange={setSidebarTab}
          documentTabsEnabled={selected !== null}
          panels={{
            search: <SearchPanel search={search} focusRequest={searchFocusRequest} />,
            notes: (
              <div className="flex min-h-0 flex-1 flex-col">
                {bookmarks.error && (
                  <p role="alert" className="text-destructive px-3 pt-2 text-xs">
                    {bookmarks.error}{" "}
                    <button type="button" className="underline" onClick={bookmarks.dismissError}>
                      閉じる
                    </button>
                  </p>
                )}
                <AnnotationListPanel
                  annotations={annotations.all}
                  bookmarks={bookmarks.bookmarks}
                  sectionTitleAt={sectionTitle}
                  onSelect={goToPosition}
                  onSelectPage={goToPage}
                  onRemoveBookmark={onRemoveBookmark}
                />
              </div>
            ),
            pages:
              pdf === null ? (
                <p className="text-muted-foreground px-3 pt-2 text-sm">開いています…</p>
              ) : (
                <ThumbnailPanel
                  pdf={pdf}
                  currentPage={currentPage}
                  bookmarkedPages={bookmarks.pages}
                  onSelectPage={goToPage}
                />
              ),
            library: (
              <LibraryPanel
                documents={documents}
                selectedId={selectedId}
                covers={covers.covers}
                error={error}
                onSelect={setSelectedId}
                onAdd={() => void handleAdd()}
                onOpenKindle={() => void openKindle()}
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
                          閉じる
                        </button>
                      </div>
                    )}
                    <BackupBar
                      auto={autoBackup.state}
                      onChooseFolder={() => void autoBackup.choose()}
                      onStopAuto={autoBackup.stop}
                      onBackUp={() => void backup.backUp()}
                      onRestore={() => void backup.restore()}
                    />
                  </div>
                }
              />
            ),
            contents: (
              <div className="min-h-0 flex-1 overflow-y-auto pt-1">
                {outline === null ? (
                  <p className="text-muted-foreground px-3 text-sm">目次を読み込んでいます…</p>
                ) : outline.length === 0 ? (
                  <p className="text-muted-foreground px-3 text-sm">この PDF には目次がありません。</p>
                ) : (
                  <>
                    {selected && chapter && (
                      <ChapterSummary
                        documentId={selected.id}
                        chapter={chapter}
                        work={translation.summaryWork}
                        savedCount={translation.summariesSaved}
                        summarized={translation.progress.summarizedChapters}
                        chapterCount={translation.progress.chapterCount}
                        onWrite={translation.writeChapterSummary}
                      />
                    )}
                    {/* Keyed by document so open and closed entries are not carried over to another book. */}
                    <OutlineTree
                    key={selectedId}
                    items={outline}
                    currentPage={currentPage}
                    onSelectPage={goToPage}
                    />
                  </>
                )}
              </div>
            ),
          }}
        />
      {/* The page is what is read, so it keeps the width its toolbar needs on one row: the panes
          beside it give way first (see ResizablePane). Only when they cannot get narrower does
          the page, down to its smallest width. */}
      <main className="min-w-[280px] flex-[1_1_772px]">
        {selected && !selected.fileExists ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm font-medium">「{selected.title}」のファイルが見つかりません。</p>
            <p className="text-muted-foreground max-w-md text-xs break-all">{selected.filePath}</p>
            <p className="text-muted-foreground text-xs">
              移動や名前の変更をした場合は、ファイルの場所を指定すると読書位置や注釈をそのまま使えます。
            </p>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void handleLocate(selected)}>
                ファイルの場所を指定…
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void handleRemove(selected)}>
                本棚から削除…
              </Button>
            </div>
          </div>
        ) : selected ? (
          <PdfViewer
            // A new file means loading again, even for the same entry, and even at the same
            // path (a newer edition saved over the old one, then picked again).
            key={`${selected.id}:${selected.filePath}:${fileVersion}`}
            ref={viewerRef}
            document={selected}
            onMetadataSaved={replaceDocument}
            onOutlineChange={setOutline}
            onCurrentPageChange={setCurrentPage}
            onShownPagesChange={showPages}
            onPdfChange={setPdf}
            onOpened={covers.ensure}
            search={sidebarTab === "search" ? search.onPages : NO_SEARCH}
            annotations={annotations}
            bookmarkedPages={bookmarks.pages}
            onToggleBookmark={onToggleBookmark}
            onProgressSaved={onProgressSaved}
            onCapture={onCapture}
            onCapturingChange={setCapturing}
            hovered={readAloud.spoken ?? (translationOpen ? hovered : null)}
            readAloud={readAloudButton}
            readAloudPlayer={readAloudPlayer}
            onTextHover={translationOpen ? onTextHover : undefined}
          />
        ) : (
          <div className="text-muted-foreground flex h-full items-center justify-center text-sm">
            左の本棚から本を選ぶか、「PDF を追加…」で登録してください。
          </div>
        )}
      </main>
      {selected && pdf && (
        <PanelColumn
          title="翻訳"
          icon={<Languages />}
          hint="このページの対訳と英語の解説"
          shortcut="⌘T"
          storageKey="translation-width"
          defaultWidth={460}
          open={translationOpen}
          onToggle={toggleTranslation}
          actions={<WorkerStatus progress={translation.progress} onPausedChange={translation.setPaused} />}
        >
          {/* One for each page on screen: in an open book the left page above the right one,
              each scrolling by itself, so neither translation has to be looked for. */}
          <div className="flex min-h-0 flex-1 flex-col divide-y">
            {shownPages.map((pageNumber, place) => (
              <TranslationPane
                // By its place, not its page: turning the page fills the same pane again.
                key={place}
                pageNumber={pageNumber}
                state={translation.pages.get(pageNumber)}
                hovered={marked}
                onHover={setHovered}
                onJump={jumpOrRead}
                onRetranslate={translation.retranslate}
                onRetry={translation.retry}
                bookLanguage={selected.language}
                bookLanguageByReader={selected.languageByReader}
                onSetBookLanguage={setSelectedLanguage}
              />
            ))}
          </div>
        </PanelColumn>
      )}
      {selected && pdf && (
        <PanelColumn
          title="AI"
          icon={<MessageCircle />}
          hint="AI に解説や質問を頼む"
          shortcut="⌘J"
          storageKey="ai-width"
          defaultWidth={360}
          open={aiOpen}
          onToggle={toggleAi}
        >
          <AiPanel
            assistant={assistant}
            selection={textSelection.selection}
            currentPage={currentPage}
            ask={
              <AskSection
                pdf={pdf}
                currentPage={currentPage}
                captures={captures}
                onRemoveCapture={removeCapture}
                capturing={capturing}
                onStartCapture={startCapture}
                onStopCapture={stopCapture}
                pagePicture={(n) => pagePicture(pdf, n)}
                bookTitle={selected.title}
                chapterTitleAt={sectionTitle}
              />
            }
            readPage={(n) => getPageText(pdf, n)}
          />
        </PanelColumn>
      )}
    </div>
  );
}

export default App;
