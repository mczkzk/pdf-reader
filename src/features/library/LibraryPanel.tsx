import { BookText, Ellipsis, FileWarning, Plus } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { Button } from "@/components/ui/button";
import type { BookLanguage, DocumentEntry } from "@/lib/api/documents";
import { cn } from "@/lib/utils";

type Props = {
  documents: DocumentEntry[];
  selectedId: number | null;
  /** The picture of each book's first page, where there is one (`null`: not read yet). */
  covers: Map<number, string> | null;
  error: string | null;
  onSelect: (id: number) => void;
  onAdd: () => void;
  onLocate: (doc: DocumentEntry) => void;
  onRemove: (doc: DocumentEntry) => void;
  /** The reader says which language a book is in, which decides whether it is translated. */
  onSetLanguage: (doc: DocumentEntry, language: BookLanguage) => void;
  /** Back up and restore controls, shown at the bottom. */
  footer: React.ReactNode;
  onDismissError: () => void;
};

export function LibraryPanel({
  documents,
  selectedId,
  covers,
  error,
  onSelect,
  onAdd,
  onLocate,
  onRemove,
  onSetLanguage,
  onDismissError,
  footer,
}: Props) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-1.5 pt-1.5 pb-1">
        <Button variant="ghost" size="sm" onClick={onAdd} className="text-muted-foreground w-full justify-start">
          <Plus />
          PDF を追加…
        </Button>
      </div>

      {error && (
        <div role="alert" className="text-destructive mx-3 mb-2 rounded-md border p-2 text-xs whitespace-pre-wrap">
          {error}
          <button type="button" className="mt-1 block underline" onClick={onDismissError}>
            閉じる
          </button>
        </div>
      )}

      {documents.length === 0 ? (
        <p className="text-muted-foreground flex-1 px-3 text-sm">まだ本がありません。</p>
      ) : (
        <ul className="flex-1 overflow-y-auto px-1.5 pb-2">
          {documents.map((doc) => (
            <li key={doc.id} className="group relative">
              <button
                type="button"
                onClick={() => onSelect(doc.id)}
                // Named by its title (and that its file is gone, if so); author and file name
                // under it are extra detail.
                aria-label={doc.fileExists ? doc.title : `ファイルが見つかりません ${doc.title}`}
                title={doc.filePath}
                className={cn(
                  "hover:bg-sidebar-accent flex w-full items-center gap-2.5 rounded-md py-1.5 pr-8 pl-2 text-left text-sm",
                  doc.id === selectedId && "bg-sidebar-accent font-medium",
                  !doc.fileExists && "text-muted-foreground",
                )}
              >
                <Cover image={covers?.get(doc.id)} missing={!doc.fileExists} />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2">{doc.title}</span>
                  {doc.author && <span className="text-muted-foreground block truncate text-xs font-normal">{doc.author}</span>}
                  {/* The title may come from inside the PDF; the file's own name is what the
                      reader knows it by in the Finder, so it is shown whenever it differs. */}
                  {fileName(doc.filePath) !== `${doc.title}.pdf` && (
                    <span className="text-muted-foreground/80 block truncate text-[11px] font-normal">{fileName(doc.filePath)}</span>
                  )}
                </span>
              </button>
              <EntryMenu doc={doc} onLocate={onLocate} onRemove={onRemove} onSetLanguage={onSetLanguage} />
            </li>
          ))}
        </ul>
      )}
      {footer}
    </div>
  );
}

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

/**
 * The book's first page, small. Every row keeps the same box, so titles line up whether or not
 * a book has its picture yet.
 */
function Cover({ image, missing }: { image: string | undefined; missing: boolean }) {
  return (
    <span className="bg-background text-muted-foreground flex h-12 w-9 shrink-0 items-center justify-center overflow-hidden rounded-sm border [&_svg]:size-4">
      {missing ? (
        <FileWarning aria-hidden />
      ) : image ? (
        // Decoration: the title next to it says which book this is.
        <img src={image} alt="" className="h-full w-full object-cover object-top" />
      ) : (
        <BookText />
      )}
    </span>
  );
}

function EntryMenu({
  doc,
  onLocate,
  onRemove,
  onSetLanguage,
}: Pick<Props, "onLocate" | "onRemove" | "onSetLanguage"> & { doc: DocumentEntry }) {
  const languageName = doc.language === "japanese" ? "日本語" : "英語";
  // How the language came to be known is said too: a guess is the thing to check when a book
  // is translated that should not be, or the other way round.
  const language =
    doc.language === null ? "言語: 本を開くと判定します" : `言語: ${languageName} (${doc.languageByReader ? "自分で指定" : "自動判定"})`;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        {/* Hidden until the entry is hovered or focused, but kept while its menu is open. */}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`「${doc.title}」の操作`}
          title="この本の操作"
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
          <MenuItem onSelect={() => onLocate(doc)}>{doc.fileExists ? "ファイルの場所を変える…" : "ファイルの場所を指定…"}</MenuItem>
          <DropdownMenu.Separator className="bg-border my-1 h-px" />
          <DropdownMenu.Label className="text-muted-foreground px-2 py-1 text-xs">{language}</DropdownMenu.Label>
          {doc.language === "japanese" && (
            <MenuItem onSelect={() => onSetLanguage(doc, "english")}>英語の本として翻訳する</MenuItem>
          )}
          {doc.language === "english" && (
            <MenuItem onSelect={() => onSetLanguage(doc, "japanese")}>日本語の本として翻訳しない</MenuItem>
          )}
          <DropdownMenu.Separator className="bg-border my-1 h-px" />
          <MenuItem destructive onSelect={() => onRemove(doc)}>
            本棚から削除…
          </MenuItem>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function MenuItem({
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
