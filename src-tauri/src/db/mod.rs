pub mod annotations;
mod backup;
pub mod bookmarks;
pub mod documents;
mod migrations;
pub mod reading_progress;
pub mod summaries;
pub mod translations;

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;

use crate::error::{AppError, AppResult};

pub const DB_FILE_NAME: &str = "library.db";

/// The single database connection, shared by all Tauri commands.
/// UI code never sees SQL: it only calls commands, which go through this type.
pub struct Database {
    conn: Mutex<Connection>,
    path: PathBuf,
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
        })
    }

    pub fn conn(&self) -> AppResult<MutexGuard<'_, Connection>> {
        self.conn.lock().map_err(|_| AppError::DatabaseLockPoisoned)
    }

    /// Writes a copy of the whole library to `dest`.
    pub fn export_backup(&self, dest: &Path) -> AppResult<()> {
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
