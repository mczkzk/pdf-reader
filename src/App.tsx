import { useEffect, useRef, useState } from "react";

import { LibrarySidebar } from "@/features/library/LibrarySidebar";
import { useLibrary } from "@/features/library/useLibrary";
import { PdfViewer } from "@/features/viewer/PdfViewer";

function App() {
  const { documents, error, addFromDialog, replaceDocument, dismissError } = useLibrary();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = documents.find((doc) => doc.id === selectedId) ?? null;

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
      <LibrarySidebar
        documents={documents}
        selectedId={selectedId}
        error={error}
        onSelect={setSelectedId}
        onAdd={() => void handleAdd()}
        onDismissError={dismissError}
      />
      <main className="min-w-0 flex-1">
        {selected ? (
          <PdfViewer key={selected.id} document={selected} onMetadataSaved={replaceDocument} />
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
