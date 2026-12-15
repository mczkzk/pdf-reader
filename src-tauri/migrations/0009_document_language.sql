-- The language a book is written in, which decides whether its pages are translated.
-- NULL until the book has been opened and looked at.
ALTER TABLE documents ADD COLUMN language TEXT CHECK (language IN ('japanese', 'english'));
-- 1 when the reader chose the language, because the app had guessed wrong. The app's own guess
-- never replaces that.
ALTER TABLE documents ADD COLUMN language_by_reader INTEGER NOT NULL DEFAULT 0;
