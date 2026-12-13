import { Ellipsis, FileWarning, Plus } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { Button } from "@/components/ui/button";
import type { DocumentEntry } from "@/lib/api/documents";
import { cn } from "@/lib/utils";

type Props = {
  documents: DocumentEntry[];
  selectedId: number | null;
  error: string | null;
  onSelect: (id: number) => void;
  onAdd: () => void;
  onLocate: (doc: DocumentEntry) => void;
  onRemove: (doc: DocumentEntry) => void;
  /** Back up and restore controls, shown at the bottom. */
  footer: React.ReactNode;
  onDismissError: () => void;
};

export function LibraryPanel({
  documents,
  selectedId,
  error,
  onSelect,
  onAdd,
  onLocate,
  onRemove,
  onDismissError,
  footer,
}: Props) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-1.5 pt-1.5 pb-1">
        <Button variant="ghost" size="sm" onClick={onAdd} className="text-muted-foreground w-full justify-start">
          <Plus />
          Add PDF…
        </Button>
      </div>

      {error && (
        <div role="alert" className="text-destructive mx-3 mb-2 rounded-md border p-2 text-xs whitespace-pre-wrap">
          {error}
          <button type="button" className="mt-1 block underline" onClick={onDismissError}>
            Dismiss
          </button>
        </div>
      )}

      {documents.length === 0 ? (
        <p className="text-muted-foreground flex-1 px-3 text-sm">No PDFs yet.</p>
      ) : (
        <ul className="flex-1 overflow-y-auto px-1.5 pb-2">
          {documents.map((doc) => (
            <li key={doc.id} className="group relative">
              <button
                type="button"
                onClick={() => onSelect(doc.id)}
                title={doc.filePath}
                className={cn(
                  "hover:bg-sidebar-accent flex w-full items-start gap-2 rounded-md py-1.5 pr-8 pl-2 text-left text-sm",
                  doc.id === selectedId && "bg-sidebar-accent font-medium",
                  !doc.fileExists && "text-muted-foreground",
                )}
              >
                {!doc.fileExists && <FileWarning className="mt-0.5 size-4 shrink-0" aria-label="File not found" />}
                <span className="line-clamp-2">{doc.title}</span>
              </button>
              <EntryMenu doc={doc} onLocate={onLocate} onRemove={onRemove} />
            </li>
          ))}
        </ul>
      )}
      {footer}
    </div>
  );
}

function EntryMenu({ doc, onLocate, onRemove }: Pick<Props, "onLocate" | "onRemove"> & { doc: DocumentEntry }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        {/* Hidden until the entry is hovered or focused, but kept while its menu is open. */}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Actions for ${doc.title}`}
          className="absolute top-1 right-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
        >
          <Ellipsis />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="bg-popover text-popover-foreground z-50 min-w-44 rounded-md border p-1 text-sm shadow-md"
        >
          <MenuItem onSelect={() => onLocate(doc)}>{doc.fileExists ? "Change file location…" : "Locate file…"}</MenuItem>
          <MenuItem destructive onSelect={() => onRemove(doc)}>
            Remove from library…
          </MenuItem>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function MenuItem({
  destructive,
  onSelect,
  children,
}: {
  destructive?: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu.Item
      onSelect={onSelect}
      className={cn(
        "data-[highlighted]:bg-accent cursor-default rounded-sm px-2 py-1.5 outline-none select-none",
        destructive && "text-destructive",
      )}
    >
      {children}
    </DropdownMenu.Item>
  );
}
