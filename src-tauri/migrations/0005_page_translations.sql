-- Phase 4: saved translations, one per page, so a page is translated only once.
CREATE TABLE page_translations (
    document_id INTEGER NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    page_number INTEGER NOT NULL CHECK (page_number >= 1),
    -- The AI model that wrote it, so a page can be translated again with a better one.
    model       TEXT    NOT NULL,
    -- Paragraphs and sentences, each with its place in the page text and its translation, as JSON.
    -- The format is defined by the TypeScript types in src/lib/api/translations.ts.
    data        TEXT    NOT NULL CHECK (json_valid(data)),
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (document_id, page_number)
);
