pub mod annotations;
mod backup;
pub mod bookmarks;
pub mod documents;
mod migrations;
pub mod reading_progress;
pub mod summaries;
pub mod translations;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;

use crate::error::{AppError, AppResult};

pub const DB_FILE_NAME: &str = "library.db";

/// The single database connection, shared by all Tauri commands.
/// UI code never sees SQL: it only calls commands, which go through this type.
pub struct Database {
    conn: Mutex<Connection>,
    path: PathBuf,
    /// Goes up each time the whole library is replaced by a backup. Work that reads a file for a
    /// while before saving compares it, so it does not save into a library it was not started for.
    generation: AtomicU64,
}

impl Database {
    pub fn open(path: &Path) -> AppResult<Self> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }

        let mut conn = Connection::open(path)?;
        // WAL keeps already-saved data safe if the app is force-quit mid-write.
        // NORMAL sync is the usual pairing with WAL: fast, and still crash-safe for the database file.
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.pragma_update(None, "foreign_keys", true)?;

        migrations::run(&mut conn, path)?;

        Ok(Self {
            conn: Mutex::new(conn),
            path: path.to_path_buf(),
            generation: AtomicU64::new(0),
        })
    }

    pub fn conn(&self) -> AppResult<MutexGuard<'_, Connection>> {
        self.conn.lock().map_err(|_| AppError::DatabaseLockPoisoned)
    }

    pub fn generation(&self) -> u64 {
        self.generation.load(Ordering::SeqCst)
    }

    /// The connection, unless the library was replaced since `seen` was read from `generation`.
    pub fn conn_if_same_library(&self, seen: u64) -> AppResult<MutexGuard<'_, Connection>> {
        let conn = self.conn()?;
        if self.generation() == seen {
            Ok(conn)
        } else {
            Err(AppError::LibraryReplaced)
        }
    }

    /// Writes a copy of the whole library to `dest`.
    pub fn export_backup(&self, dest: &Path) -> AppResult<()> {
        // Writing the backup over the library in use (or the files SQLite keeps beside it)
        // would destroy the very thing being backed up.
        let own = [
            self.path.clone(),
            self.path.with_extension("db-wal"),
            self.path.with_extension("db-shm"),
        ];
        let same = |a: &Path, b: &Path| match (a.canonicalize(), b.canonicalize()) {
            (Ok(a), Ok(b)) => a == b,
            _ => a == b,
        };
        if own.iter().any(|file| same(file, dest)) {
            return Err(AppError::BackupOverLibrary(
                dest.to_string_lossy().into_owned(),
            ));
        }
        let conn = self.conn()?;
        backup::export(&conn, dest)
    }

    /// Replaces the library with a backup. Returns where the library as it was just before is
    /// kept, so the user can go back to it.
    pub fn import_backup(&self, source: &Path) -> AppResult<PathBuf> {
        let work_dir = self.path.parent().unwrap_or(Path::new("."));
        // Named by the moment, so restoring twice in a row does not write the second safety copy
        // over the first, which is the only copy of the library as it was to begin with.
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|since| since.as_secs())
            .unwrap_or(0);
        let safety_copy = self
            .path
            .with_extension(format!("before-restore-{now}.bak.db"));
        let mut conn = self.conn()?;
        backup::import(&mut conn, source, work_dir, &safety_copy)?;
        self.generation.fetch_add(1, Ordering::SeqCst);
        Ok(safety_copy)
    }
}

/// A fresh in-memory database with the full schema, for tests.
#[cfg(test)]
pub fn test_connection() -> Connection {
    let mut conn = Connection::open_in_memory().unwrap();
    conn.pragma_update(None, "foreign_keys", true).unwrap();
    migrations::run(&mut conn, Path::new(":memory:")).unwrap();
    conn
}
