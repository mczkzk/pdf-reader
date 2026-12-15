pub mod annotations;
mod backup;
pub mod bookmarks;
pub mod covers;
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
    /// How many changes the library had seen at the last automatic backup of this run, so an
    /// unchanged library is not written out again and again. `u64::MAX`: none yet.
    backed_up_at: AtomicU64,
}

/// What an automatic backup did.
#[derive(Debug, PartialEq)]
pub enum AutoBackup {
    Written(PathBuf),
    /// Nothing changed since the last one, which is still there (at this place).
    Unchanged(PathBuf),
    /// The folder is not there (its disk is not connected, say).
    FolderMissing,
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
            backed_up_at: AtomicU64::new(u64::MAX),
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

    /// Writes today's backup into `folder`, under a name of the app's own, and removes its own
    /// oldest ones there. One file per day: a later backup on the same day replaces the earlier.
    pub fn auto_backup(&self, folder: &Path, day: &str) -> AppResult<AutoBackup> {
        let name =
            backup::auto_backup_name(day).ok_or_else(|| AppError::BadRequest("day".into()))?;
        if !folder.is_dir() {
            return Ok(AutoBackup::FolderMissing);
        }
        let dest = folder.join(name);
        let conn = self.conn()?;
        let changes = conn.total_changes();
        if dest.exists() && self.backed_up_at.load(Ordering::SeqCst) == changes {
            return Ok(AutoBackup::Unchanged(dest));
        }
        backup::export(&conn, &dest)?;
        self.backed_up_at.store(changes, Ordering::SeqCst);
        backup::prune_auto_backups(folder, backup::AUTO_BACKUPS_KEPT)?;
        Ok(AutoBackup::Written(dest))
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
        // A different library now: it is to be backed up whatever the count of changes says.
        self.backed_up_at.store(u64::MAX, Ordering::SeqCst);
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

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("local-pdf-reader-db-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn the_automatic_backup_is_written_once_and_again_only_after_a_change() {
        let dir = temp_dir("auto");
        let folder = dir.join("backups");
        std::fs::create_dir_all(&folder).unwrap();
        let db = Database::open(&dir.join("library.db")).unwrap();
        let today = folder.join("pdf-reader-auto-2026-01-31.db");

        assert_eq!(
            db.auto_backup(&folder, "2026-01-31").unwrap(),
            AutoBackup::Written(today.clone())
        );
        assert_eq!(
            db.auto_backup(&folder, "2026-01-31").unwrap(),
            AutoBackup::Unchanged(today.clone())
        );

        documents::insert_or_get(&db.conn().unwrap(), "/books/a.pdf", "added").unwrap();
        assert_eq!(
            db.auto_backup(&folder, "2026-01-31").unwrap(),
            AutoBackup::Written(today)
        );
    }

    #[test]
    fn a_folder_that_is_not_there_is_reported_not_made() {
        let dir = temp_dir("auto-missing");
        let db = Database::open(&dir.join("library.db")).unwrap();
        let folder = dir.join("disk-not-connected");

        assert_eq!(
            db.auto_backup(&folder, "2026-01-31").unwrap(),
            AutoBackup::FolderMissing
        );
        assert!(!folder.exists());
    }
}
