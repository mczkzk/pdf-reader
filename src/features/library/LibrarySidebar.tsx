import { FileWarning, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { DocumentEntry } from "@/lib/api/documents";
import { cn } from "@/lib/utils";

type Props = {
  documents: DocumentEntry[];
  selectedId: number | null;
  error: string | null;
  onSelect: (id: number) => void;
  onAdd: () => void;
  onDismissError: () => void;
};

export function LibrarySidebar({ documents, selectedId, error, onSelect, onAdd, onDismissError }: Props) {
  return (
    <aside className="bg-sidebar text-sidebar-foreground flex h-full w-64 shrink-0 flex-col border-r">
      <header className="flex items-center justify-between px-3 py-2">
        <h2 className="text-sm font-semibold">Library</h2>
        <Button variant="ghost" size="icon-sm" onClick={onAdd} aria-label="Add PDF">
          <Plus />
        </Button>
      </header>

      {error && (
        <div role="alert" className="text-destructive mx-3 mb-2 rounded-md border p-2 text-xs whitespace-pre-wrap">
          {error}
          <button type="button" className="mt-1 block underline" onClick={onDismissError}>
            Dismiss
          </button>
        </div>
      )}

      {documents.length === 0 ? (
        <p className="text-muted-foreground px-3 text-sm">No PDFs yet. Click + to add one.</p>
      ) : (
        <ul className="flex-1 overflow-y-auto px-1.5 pb-2">
          {documents.map((doc) => (
            <li key={doc.id}>
              <button
                type="button"
                onClick={() => onSelect(doc.id)}
                title={doc.filePath}
                className={cn(
                  "hover:bg-sidebar-accent flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                  doc.id === selectedId && "bg-sidebar-accent font-medium",
                  !doc.fileExists && "text-muted-foreground",
                )}
              >
                {!doc.fileExists && <FileWarning className="mt-0.5 size-4 shrink-0" aria-label="File not found" />}
                <span className="line-clamp-2">{doc.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
