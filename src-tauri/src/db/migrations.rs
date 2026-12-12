use std::path::Path;

use rusqlite::Connection;

use crate::error::{AppError, AppResult};

/// Ordered list of schema changes. The position in this list (starting at 1)
/// is the schema version, stored in SQLite's `user_version`.
/// Never edit or reorder a shipped entry: add a new file instead.
const MIGRATIONS: &[&str] = &[include_str!("../../migrations/0001_init.sql")];

pub fn latest_version() -> i64 {
    MIGRATIONS.len() as i64
}

pub fn current_version(conn: &Connection) -> AppResult<i64> {
    Ok(conn.query_row("PRAGMA user_version", [], |row| row.get(0))?)
}

/// Brings the database up to the latest schema.
/// If an existing database is about to change, a copy is written next to it first,
/// so a failed or wrong migration never costs the user their notes.
pub fn run(conn: &mut Connection, db_path: &Path) -> AppResult<()> {
    let current = current_version(conn)?;
    let latest = latest_version();

    if current > latest {
        // A newer build of the app wrote this file. Changing it could break that build's data.
        return Err(AppError::SchemaTooNew {
            found: current,
            supported: latest,
        });
    }
    if current == latest {
        return Ok(());
    }

    if current > 0 {
        backup_before_migration(conn, db_path, current)?;
    }

    for (index, sql) in MIGRATIONS.iter().enumerate().skip(current as usize) {
        let version = index as i64 + 1;
        let tx = conn.transaction()?;
        tx.execute_batch(sql)
            .map_err(|source| AppError::Migration { version, source })?;
        // Saved in the same transaction, so a crash leaves either the old or the new schema.
        tx.pragma_update(None, "user_version", version)?;
        tx.commit()?;
    }

    Ok(())
}

fn backup_before_migration(conn: &Connection, db_path: &Path, from_version: i64) -> AppResult<()> {
    let backup_path = db_path.with_extension(format!("v{from_version}.bak.db"));
    if backup_path.exists() {
        std::fs::remove_file(&backup_path)?;
    }
    conn.execute("VACUUM INTO ?1", [backup_path.to_string_lossy()])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_db_path(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "local-pdf-reader-test-{name}-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir.join("library.db")
    }

    #[test]
    fn migrates_empty_database_to_latest() {
        let path = temp_db_path("empty");
        let _ = std::fs::remove_file(&path);
        let mut conn = Connection::open(&path).unwrap();

        run(&mut conn, &path).unwrap();

        assert_eq!(current_version(&conn).unwrap(), latest_version());
        let tables: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('documents', 'reading_progress')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(tables, 2);
    }

    #[test]
    fn running_twice_changes_nothing() {
        let path = temp_db_path("twice");
        let _ = std::fs::remove_file(&path);
        let mut conn = Connection::open(&path).unwrap();

        run(&mut conn, &path).unwrap();
        run(&mut conn, &path).unwrap();

        assert_eq!(current_version(&conn).unwrap(), latest_version());
    }

    #[test]
    fn refuses_database_from_newer_app() {
        let path = temp_db_path("newer");
        let _ = std::fs::remove_file(&path);
        let mut conn = Connection::open(&path).unwrap();
        conn.pragma_update(None, "user_version", latest_version() + 1)
            .unwrap();

        let result = run(&mut conn, &path);

        assert!(matches!(result, Err(AppError::SchemaTooNew { .. })));
    }
}
