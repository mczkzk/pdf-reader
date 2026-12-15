use std::path::Path;

use rusqlite::Connection;

use crate::error::{AppError, AppResult};

/// Ordered list of schema changes. The position in this list (starting at 1)
/// is the schema version, stored in SQLite's `user_version`.
/// Never edit or reorder a shipped entry: add a new file instead.
const MIGRATIONS: &[&str] = &[
    include_str!("../../migrations/0001_init.sql"),
    include_str!("../../migrations/0002_zoom_fit.sql"),
    include_str!("../../migrations/0003_annotations.sql"),
    include_str!("../../migrations/0004_bookmarks.sql"),
    include_str!("../../migrations/0005_page_translations.sql"),
    include_str!("../../migrations/0006_summaries.sql"),
    include_str!("../../migrations/0007_content_hash.sql"),
    include_str!("../../migrations/0008_covers.sql"),
    include_str!("../../migrations/0009_document_language.sql"),
    include_str!("../../migrations/0010_spread_display_mode.sql"),
];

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
    super::backup::export(
        conn,
        &db_path.with_extension(format!("v{from_version}.bak.db")),
    )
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
    fn upgrading_keeps_saved_rows_and_writes_a_backup() {
        let path = temp_db_path("upgrade");
        let backup = path.with_extension("v1.bak.db");
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(&backup);
        let mut conn = Connection::open(&path).unwrap();
        // A database as the first release left it, with one book being read.
        conn.execute_batch(MIGRATIONS[0]).unwrap();
        conn.pragma_update(None, "user_version", 1).unwrap();
        conn.execute_batch(
            "INSERT INTO documents (id, file_path, title, page_count) VALUES (1, '/books/a.pdf', 'a', 10);
             INSERT INTO reading_progress (document_id, current_page, zoom_level) VALUES (1, 7, 1.5);",
        )
        .unwrap();

        run(&mut conn, &path).unwrap();

        assert_eq!(current_version(&conn).unwrap(), latest_version());
        let (page, zoom, fit): (i64, f64, Option<String>) = conn
            .query_row(
                "SELECT current_page, zoom_level, zoom_fit FROM reading_progress WHERE document_id = 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!((page, zoom, fit), (7, 1.5, None));
        assert!(backup.is_file());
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
