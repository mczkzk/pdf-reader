use std::io::Read;
use std::path::Path;
use std::sync::Mutex;

use serde::Serialize;
use tauri::State;
use tauri::ipc::Response;

use crate::content_hash;
use crate::db::annotations::{self, Annotation, AnnotationInput};
use crate::db::bookmarks::{self, Bookmark};
use crate::db::covers::{self, Cover};
use crate::db::documents::{self, Document};
use crate::db::reading_progress::{self, ReadingPosition, ReadingProgress};
use crate::db::summaries::{self, Summary};
use crate::db::translations::{self, PageTranslation};
use crate::db::{AutoBackup, Database};
use crate::error::{AppError, AppResult};
use crate::settings::{AutoBackupChoice, Settings};

/// A library entry plus whether its PDF is still where it was registered.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentEntry {
    #[serde(flatten)]
    pub document: Document,
    pub file_exists: bool,
}

impl From<Document> for DocumentEntry {
    fn from(document: Document) -> Self {
        let file_exists = Path::new(&document.file_path).is_file();
        Self {
            document,
            file_exists,
        }
    }
}

#[tauri::command]
pub fn list_documents(db: State<'_, Database>) -> AppResult<Vec<DocumentEntry>> {
    let conn = db.conn()?;
    Ok(documents::list(&conn)?
        .into_iter()
        .map(Into::into)
        .collect())
}

/// Told to the window when files were opened with the app; it then calls `take_opened_files`.
pub const FILES_OPENED_EVENT: &str = "files-opened";

/// Files the system asked the app to open, kept until the window takes them. Paths only: a file
/// becomes readable by the window when it is added to the library like any other.
#[derive(Default)]
pub struct OpenedFiles(Mutex<Vec<String>>);

impl OpenedFiles {
    pub fn add(&self, paths: impl Iterator<Item = String>) {
        self.lock().extend(paths);
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<String>> {
        // The list is still whole if another thread panicked while holding it.
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// Hands over the files opened with the app since the last call, each only once.
#[tauri::command]
pub fn take_opened_files(opened: State<'_, OpenedFiles>) -> Vec<String> {
    std::mem::take(&mut *opened.lock())
}

// `async` here and on the two commands below it: each reads a whole PDF to fingerprint it,
// which must not hold up the window.
#[tauri::command(async)]
pub fn add_document(db: State<'_, Database>, path: String) -> AppResult<DocumentEntry> {
    let file_path = Path::new(&path);
    ensure_pdf(file_path)?;

    // The file name to start with. The title the PDF gives itself replaces it once the PDF has
    // been opened and read (`update_document_metadata`), if it has a usable one.
    let title = file_path
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.clone());

    let library = db.generation();
    let (document, known) = {
        let conn = db.conn()?;
        let document = documents::insert_or_get(&conn, &path, &title)?;
        let known = documents::content_hash(&conn, document.id)?.is_some();
        (document, known)
    };
    if !known {
        // Read without holding the database, so saves from the rest of the app are not kept waiting.
        let hash = content_hash::of_file(file_path)?;
        let conn = db.conn_if_same_library(library)?;
        documents::set_content_hash(&conn, document.id, &hash)?;
    }
    Ok(document.into())
}

#[tauri::command]
pub fn update_document_metadata(
    db: State<'_, Database>,
    id: i64,
    title: Option<String>,
    author: Option<String>,
    page_count: i64,
) -> AppResult<DocumentEntry> {
    let conn = db.conn()?;
    Ok(
        documents::update_metadata(&conn, id, title.as_deref(), author.as_deref(), page_count)?
            .into(),
    )
}

/// `by_reader`: the reader chose the language; otherwise it is the app's guess from the pages.
#[tauri::command]
pub fn set_document_language(
    db: State<'_, Database>,
    id: i64,
    language: String,
    by_reader: bool,
) -> AppResult<DocumentEntry> {
    let conn = db.conn()?;
    Ok(documents::set_language(&conn, id, &language, by_reader)?.into())
}

/// Sends the PDF as raw bytes. Only files registered in the library can be read,
/// so the UI cannot be used to read any other file on the disk.
#[tauri::command]
pub async fn read_document_file(db: State<'_, Database>, id: i64) -> AppResult<Response> {
    let file_path = {
        let conn = db.conn()?;
        documents::get(&conn, id)?.file_path
    };
    if !Path::new(&file_path).is_file() {
        return Err(AppError::FileMissing(file_path));
    }
    let bytes = std::fs::read(&file_path)?;
    // Books added before fingerprints were kept get theirs the first time they are opened.
    {
        let conn = db.conn()?;
        if documents::content_hash(&conn, id)?.is_none() {
            documents::set_content_hash(&conn, id, &content_hash::of_bytes(&bytes))?;
        }
    }
    Ok(Response::new(bytes))
}

/// Whether a file is the one a book was made from, by its bytes.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum FileMatch {
    Same,
    Different,
    /// The book has no fingerprint yet (it was added before they were kept) and its own file is
    /// gone, so there is nothing to compare with.
    Unknown,
}

/// Asked before pointing a book at another file: everything saved about the book (notes,
/// translations) would end up on the wrong pages if the file is a different PDF.
#[tauri::command(async)]
pub fn compare_document_file(
    db: State<'_, Database>,
    id: i64,
    path: String,
) -> AppResult<FileMatch> {
    ensure_pdf(Path::new(&path))?;
    let library = db.generation();
    let (known, own_path) = {
        let conn = db.conn()?;
        // Refused here already, so the reader is not asked about a file that cannot be used.
        documents::ensure_not_another_book(&conn, id, &path)?;
        (
            documents::content_hash(&conn, id)?,
            documents::get(&conn, id)?.file_path,
        )
    };
    let known = match known {
        Some(hash) => Some(hash),
        // No fingerprint yet: taken now from the book's own file, if that is still where it was.
        None => match content_hash::of_file(Path::new(&own_path)) {
            Ok(hash) => {
                let conn = db.conn_if_same_library(library)?;
                documents::set_content_hash(&conn, id, &hash)?;
                Some(hash)
            }
            Err(_) => None,
        },
    };
    Ok(match known {
        None => FileMatch::Unknown,
        Some(hash) if hash == content_hash::of_file(Path::new(&path))? => FileMatch::Same,
        Some(_) => FileMatch::Different,
    })
}

/// For a file that was moved or renamed outside the app. The book takes on the fingerprint of
/// the file it now points at.
#[tauri::command(async)]
pub fn relink_document(db: State<'_, Database>, id: i64, path: String) -> AppResult<DocumentEntry> {
    ensure_pdf(Path::new(&path))?;
    let library = db.generation();
    let hash = content_hash::of_file(Path::new(&path))?;
    // A backup restored while the file was read may hold another book under this id.
    let conn = db.conn_if_same_library(library)?;
    let document = documents::relink(&conn, id, &path)?;
    documents::set_content_hash(&conn, id, &hash)?;
    Ok(document.into())
}

/// Removes the entry only. The PDF file stays where it is.
#[tauri::command]
pub fn remove_document(db: State<'_, Database>, id: i64) -> AppResult<()> {
    let conn = db.conn()?;
    documents::remove(&conn, id)
}

#[tauri::command]
pub fn list_bookmarks(db: State<'_, Database>, id: i64) -> AppResult<Vec<Bookmark>> {
    let conn = db.conn()?;
    bookmarks::list(&conn, id)
}

#[tauri::command]
pub fn add_bookmark(db: State<'_, Database>, id: i64, page_number: i64) -> AppResult<Bookmark> {
    let conn = db.conn()?;
    bookmarks::add(&conn, id, page_number)
}

#[tauri::command]
pub fn remove_bookmark(db: State<'_, Database>, bookmark_id: i64) -> AppResult<()> {
    let conn = db.conn()?;
    bookmarks::remove(&conn, bookmark_id)
}

/// `None` when the page has not been translated yet.
#[tauri::command]
pub fn get_page_translation(
    db: State<'_, Database>,
    id: i64,
    page_number: i64,
) -> AppResult<Option<PageTranslation>> {
    let conn = db.conn()?;
    translations::get(&conn, id, page_number)
}

/// The pages of a document that already have a saved translation.
#[tauri::command]
pub fn list_translated_pages(db: State<'_, Database>, id: i64) -> AppResult<Vec<i64>> {
    let conn = db.conn()?;
    translations::list_pages(&conn, id)
}

#[tauri::command]
pub fn save_page_translation(
    db: State<'_, Database>,
    id: i64,
    page_number: i64,
    model: String,
    data: serde_json::Value,
) -> AppResult<PageTranslation> {
    let conn = db.conn()?;
    translations::save(&conn, id, page_number, &model, &data)
}

/// `None` when these pages have not been summarized yet.
#[tauri::command]
pub fn get_summary(
    db: State<'_, Database>,
    id: i64,
    first_page: i64,
    last_page: i64,
) -> AppResult<Option<Summary>> {
    let conn = db.conn()?;
    summaries::get(&conn, id, first_page, last_page)
}

#[tauri::command]
pub fn list_summaries(db: State<'_, Database>, id: i64) -> AppResult<Vec<Summary>> {
    let conn = db.conn()?;
    summaries::list(&conn, id)
}

#[tauri::command]
pub fn save_summary(db: State<'_, Database>, id: i64, summary: Summary) -> AppResult<Summary> {
    let conn = db.conn()?;
    summaries::save(&conn, id, &summary)
}

#[tauri::command]
pub fn list_covers(db: State<'_, Database>) -> AppResult<Vec<Cover>> {
    let conn = db.conn()?;
    covers::list(&conn)
}

#[tauri::command]
pub fn save_cover(db: State<'_, Database>, id: i64, image: String) -> AppResult<()> {
    let conn = db.conn()?;
    covers::save(&conn, id, &image)
}

/// Writes a copy of the library (not the PDF files) to a file the user picked.
/// Off the main thread, because copying a large library takes long enough to freeze the window.
#[tauri::command(async)]
pub fn export_backup(db: State<'_, Database>, path: String) -> AppResult<()> {
    db.export_backup(Path::new(&path))
}

/// What `auto_backup` did, as the UI is told.
#[derive(Debug, Serialize)]
#[serde(tag = "status", rename_all = "lowercase")]
pub enum AutoBackupResult {
    // `saved_at`: when today's backup file was last written, in milliseconds since 1970. Read
    // from the file itself, so what the reader is shown is what is really on the disk.
    #[serde(rename_all = "camelCase")]
    Written {
        path: String,
        saved_at: u64,
    },
    #[serde(rename_all = "camelCase")]
    Unchanged {
        saved_at: u64,
    },
    Missing,
}

/// When a file was last written, in milliseconds since 1970 (0 if that cannot be read).
fn written_at(path: &Path) -> u64 {
    std::fs::metadata(path)
        .and_then(|file| file.modified())
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|since| since.as_millis() as u64)
        .unwrap_or(0)
}

/// Keeps a copy of the library in a folder the reader chose once, without being asked each
/// time: today's copy is written (or replaced) and the oldest of these copies are removed.
/// `day` is today's date where the reader is, as `2026-01-31`.
#[tauri::command(async)]
pub fn auto_backup(
    db: State<'_, Database>,
    folder: String,
    day: String,
) -> AppResult<AutoBackupResult> {
    Ok(match db.auto_backup(Path::new(&folder), &day)? {
        AutoBackup::Written(path) => AutoBackupResult::Written {
            saved_at: written_at(&path),
            path: path.to_string_lossy().into_owned(),
        },
        AutoBackup::Unchanged(path) => AutoBackupResult::Unchanged {
            saved_at: written_at(&path),
        },
        AutoBackup::FolderMissing => AutoBackupResult::Missing,
    })
}

/// Where the reader chose to keep automatic backups. `None`: never chosen on this Mac.
#[tauri::command]
pub fn get_auto_backup_choice(
    settings: State<'_, Settings>,
) -> AppResult<Option<AutoBackupChoice>> {
    settings.auto_backup()
}

/// Remembers the folder for automatic backups, or with `None` that they are turned off.
#[tauri::command]
pub fn set_auto_backup_folder(
    settings: State<'_, Settings>,
    folder: Option<String>,
) -> AppResult<()> {
    settings.set_auto_backup(folder)
}

/// Replaces the library with a backup the user picked. Returns where the previous library was
/// saved, so the user can be told how to go back.
#[tauri::command(async)]
pub fn import_backup(db: State<'_, Database>, path: String) -> AppResult<String> {
    Ok(db
        .import_backup(Path::new(&path))?
        .to_string_lossy()
        .into_owned())
}

/// `None` when the document has never been opened.
#[tauri::command]
pub fn get_reading_progress(
    db: State<'_, Database>,
    id: i64,
) -> AppResult<Option<ReadingProgress>> {
    let conn = db.conn()?;
    reading_progress::get(&conn, id)
}

#[tauri::command]
pub fn save_reading_progress(
    db: State<'_, Database>,
    id: i64,
    position: ReadingPosition,
) -> AppResult<ReadingProgress> {
    let conn = db.conn()?;
    reading_progress::save(&conn, id, &position)
}

#[tauri::command]
pub fn list_annotations(db: State<'_, Database>, id: i64) -> AppResult<Vec<Annotation>> {
    let conn = db.conn()?;
    annotations::list(&conn, id)
}

#[tauri::command]
pub fn create_annotation(
    db: State<'_, Database>,
    id: i64,
    annotation: AnnotationInput,
) -> AppResult<Annotation> {
    let conn = db.conn()?;
    annotations::create(&conn, id, &annotation)
}

#[tauri::command]
pub fn update_annotation(
    db: State<'_, Database>,
    annotation_id: i64,
    annotation: AnnotationInput,
) -> AppResult<Annotation> {
    let conn = db.conn()?;
    annotations::update(&conn, annotation_id, &annotation)
}

#[tauri::command]
pub fn delete_annotation(db: State<'_, Database>, annotation_id: i64) -> AppResult<()> {
    let conn = db.conn()?;
    annotations::delete(&conn, annotation_id)
}

/// Puts back a deleted annotation with its old id, for undo.
#[tauri::command]
pub fn restore_annotation(
    db: State<'_, Database>,
    annotation: Annotation,
) -> AppResult<Annotation> {
    let conn = db.conn()?;
    annotations::restore(&conn, &annotation)
}

/// PDF files start with "%PDF-", but some tools put a few bytes before it,
/// so the first 1 KB is searched, as PDF readers commonly do.
fn ensure_pdf(path: &Path) -> AppResult<()> {
    let display = path.to_string_lossy().into_owned();
    if !path.is_file() {
        return Err(AppError::FileMissing(display));
    }
    let mut head = Vec::with_capacity(1024);
    std::fs::File::open(path)?
        .take(1024)
        .read_to_end(&mut head)?;
    if head.windows(5).any(|window| window == b"%PDF-") {
        Ok(())
    } else {
        Err(AppError::NotAPdf(display))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_temp(name: &str, contents: &[u8]) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("local-pdf-reader-cmd-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        std::fs::write(&path, contents).unwrap();
        path
    }

    #[test]
    fn accepts_file_with_pdf_header() {
        let path = write_temp("ok.pdf", b"%PDF-1.7\n...");
        assert!(ensure_pdf(&path).is_ok());
    }

    #[test]
    fn accepts_header_after_leading_bytes() {
        let path = write_temp("prefixed.pdf", b"\xEF\xBB\xBF  %PDF-1.4\n...");
        assert!(ensure_pdf(&path).is_ok());
    }

    #[test]
    fn rejects_non_pdf() {
        let path = write_temp("fake.pdf", b"hello");
        assert!(matches!(ensure_pdf(&path), Err(AppError::NotAPdf(_))));
    }

    #[test]
    fn reports_missing_file() {
        let path = std::env::temp_dir().join("local-pdf-reader-does-not-exist.pdf");
        assert!(matches!(ensure_pdf(&path), Err(AppError::FileMissing(_))));
    }
}
