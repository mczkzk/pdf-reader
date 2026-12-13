use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("database error: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("migration to schema version {version} failed: {source}")]
    Migration {
        version: i64,
        source: rusqlite::Error,
    },

    #[error(
        "the database was created by a newer version of this app (schema {found}, this app supports up to {supported})"
    )]
    SchemaTooNew { found: i64, supported: i64 },

    #[error("the database lock is broken because an earlier operation crashed")]
    DatabaseLockPoisoned,

    #[error("file system error: {0}")]
    Io(#[from] std::io::Error),

    #[error("no document with id {0} in the library")]
    DocumentNotFound(i64),

    #[error("the file is no longer at {0}. It may have been moved or deleted")]
    FileMissing(String),

    #[error("{0} is not a PDF file")]
    NotAPdf(String),

    #[error("{0} is not a library backup from this app")]
    NotABackup(String),

    #[error("no bookmark with id {0}")]
    BookmarkNotFound(i64),

    #[error("no annotation with id {0}")]
    AnnotationNotFound(i64),

    #[error("{0} is already in the library as another entry")]
    AlreadyInLibrary(String),

    #[error("could not find the app data folder: {0}")]
    AppDataDir(String),
}

// Tauri sends command errors to the UI as JSON, so the error is sent as its message text.
impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
