//! Translations of paragraphs read from Kindle and the notes on them, so a page is worked on only
//! once.
//!
//! In a file of its own and not in the library, because the library is backed up into a folder
//! of the reader's choice. The English itself is not kept: a fingerprint of it is enough to
//! find its translation again. Only the few words that a note explains are. Losing the file only costs the time to translate again.

use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::error::AppResult;

pub const FILE_NAME: &str = "kindle-translations.db";

pub struct Memory(Mutex<Connection>);

/// A hard expression in a paragraph. Mirrors `ModelNote` in src/lib/ai/translate.ts.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Note {
    expression: String,
    meaning: String,
    explanation: String,
}

impl Memory {
    /// A file that cannot be used must not keep the app from starting: the translations are then
    /// only remembered until it quits.
    pub fn open(path: &Path) -> AppResult<Self> {
        let conn = Connection::open(path)
            .and_then(prepared)
            .or_else(|_| Connection::open_in_memory().and_then(prepared))?;
        Ok(Self(Mutex::new(conn)))
    }

    /// The translations of a paragraph, one per sentence, or `None` if it is not known.
    pub fn recall(&self, paragraph: &str) -> AppResult<Option<Vec<String>>> {
        let saved: Option<String> = self
            .lock()
            .query_row(
                "SELECT translations FROM paragraphs WHERE fingerprint = ?1",
                [fingerprint(paragraph)],
                |row| row.get(0),
            )
            .optional()?;
        // Something unreadable is as good as nothing: it is translated again and replaced.
        Ok(saved.and_then(|json| serde_json::from_str(&json).ok()))
    }

    pub fn keep(&self, paragraph: &str, model: &str, translations: &[String]) -> AppResult<()> {
        self.lock().execute(
            "INSERT OR REPLACE INTO paragraphs (fingerprint, model, translations) VALUES (?1, ?2, ?3)",
            params![
                fingerprint(paragraph),
                model,
                serde_json::json!(translations).to_string()
            ],
        )?;
        Ok(())
    }

    /// The notes on a paragraph, or `None` if none were written yet. An empty list means there was
    /// nothing to explain.
    pub fn recall_notes(&self, paragraph: &str) -> AppResult<Option<Vec<Note>>> {
        let saved: Option<String> = self
            .lock()
            .query_row(
                "SELECT notes FROM notes WHERE fingerprint = ?1",
                [fingerprint(paragraph)],
                |row| row.get(0),
            )
            .optional()?;
        Ok(saved.and_then(|json| serde_json::from_str(&json).ok()))
    }

    pub fn keep_notes(&self, paragraph: &str, model: &str, notes: &[Note]) -> AppResult<()> {
        self.lock().execute(
            "INSERT OR REPLACE INTO notes (fingerprint, model, notes) VALUES (?1, ?2, ?3)",
            params![
                fingerprint(paragraph),
                model,
                serde_json::json!(notes).to_string()
            ],
        )?;
        Ok(())
    }

    fn lock(&self) -> MutexGuard<'_, Connection> {
        // Each call is one statement, so a panic leaves nothing half done.
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn prepared(conn: Connection) -> rusqlite::Result<Connection> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS paragraphs (
             fingerprint  TEXT PRIMARY KEY,
             model        TEXT NOT NULL,
             translations TEXT NOT NULL,
             created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         );
         CREATE TABLE IF NOT EXISTS notes (
             fingerprint  TEXT PRIMARY KEY,
             model        TEXT NOT NULL,
             notes        TEXT NOT NULL,
             created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         );",
    )?;
    Ok(conn)
}

/// The same for two readings of one paragraph: spaces and marks come out a little differently
/// from picture to picture.
fn fingerprint(paragraph: &str) -> String {
    let words: String = paragraph
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect();
    Sha256::digest(words)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn memory() -> Memory {
        Memory(Mutex::new(
            prepared(Connection::open_in_memory().unwrap()).unwrap(),
        ))
    }

    #[test]
    fn a_paragraph_is_found_again_although_its_marks_were_read_differently() {
        let memory = memory();
        memory
            .keep("The first page, has one.", "m", &["訳".into()])
            .unwrap();
        assert_eq!(
            memory.recall("The first page has  one").unwrap(),
            Some(vec!["訳".to_string()])
        );
        assert_eq!(memory.recall("The second page has one").unwrap(), None);
    }

    #[test]
    fn translating_again_replaces() {
        let memory = memory();
        memory.keep("One.", "m", &["古い".into()]).unwrap();
        memory.keep("One.", "m", &["新しい".into()]).unwrap();
        assert_eq!(
            memory.recall("One.").unwrap(),
            Some(vec!["新しい".to_string()])
        );
    }

    #[test]
    fn notes_are_kept_beside_the_translation_also_when_there_are_none() {
        let memory = memory();
        let note = Note {
            expression: "come up with".into(),
            meaning: "思いつく".into(),
            explanation: "句動詞".into(),
        };
        memory
            .keep_notes("They come up with it.", "m", std::slice::from_ref(&note))
            .unwrap();
        memory.keep_notes("Plain words.", "m", &[]).unwrap();
        assert_eq!(
            memory.recall_notes("They come up with it").unwrap(),
            Some(vec![note])
        );
        assert_eq!(memory.recall_notes("Plain words.").unwrap(), Some(vec![]));
        assert_eq!(memory.recall_notes("Something else.").unwrap(), None);
        assert_eq!(memory.recall("They come up with it.").unwrap(), None);
    }

    #[test]
    fn the_english_is_not_in_the_table() {
        let memory = memory();
        memory.keep("Secret words.", "m", &["訳".into()]).unwrap();
        let found: i64 = memory
            .lock()
            .query_row(
                "SELECT COUNT(*) FROM paragraphs
                 WHERE lower(fingerprint || model || translations) LIKE '%secret%'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(found, 0);
    }

    #[test]
    fn a_file_that_cannot_be_opened_does_not_stop_the_app() {
        let memory = Memory::open(Path::new("/no/such/folder/file.db")).unwrap();
        memory.keep("One.", "m", &["訳".into()]).unwrap();
        assert!(memory.recall("One.").unwrap().is_some());
    }
}
