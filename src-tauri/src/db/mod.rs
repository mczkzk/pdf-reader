pub mod annotations;
pub mod documents;
mod migrations;
pub mod reading_progress;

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

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn schema_version(&self) -> AppResult<i64> {
        let conn = self.conn()?;
        migrations::current_version(&conn)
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
