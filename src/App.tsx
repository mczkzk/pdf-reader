import { useEffect, useRef, useState } from "react";

import { LibraryPanel } from "@/features/library/LibraryPanel";
import { useLibrary } from "@/features/library/useLibrary";
import { OutlineTree } from "@/features/outline/OutlineTree";
import { Sidebar } from "@/features/sidebar/Sidebar";
import { PdfViewer, type PdfViewerHandle } from "@/features/viewer/PdfViewer";
import type { OutlineItem } from "@/lib/pdf/outline";

function App() {
  const { documents, error, addFromDialog, replaceDocument, dismissError } = useLibrary();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = documents.find((doc) => doc.id === selectedId) ?? null;
  const viewerRef = useRef<PdfViewerHandle>(null);
  const [outline, setOutline] = useState<OutlineItem[] | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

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

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar
        contentsEnabled={selected !== null}
        library={
          <LibraryPanel
            documents={documents}
            selectedId={selectedId}
            error={error}
            onSelect={setSelectedId}
            onAdd={() => void handleAdd()}
            onDismissError={dismissError}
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
        {selected ? (
          <PdfViewer
            key={selected.id}
            ref={viewerRef}
            document={selected}
            onMetadataSaved={replaceDocument}
            onOutlineChange={setOutline}
            onCurrentPageChange={setCurrentPage}
          />
        ) : (
          <div className="text-muted-foreground flex h-full items-center justify-center text-sm">
            Choose a PDF from the library, or add one with +.
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
