mod commands;
mod db;
mod error;

use tauri::Manager;

use crate::db::{DB_FILE_NAME, Database};
use crate::error::AppError;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| AppError::AppDataDir(e.to_string()))?;
            let database = Database::open(&data_dir.join(DB_FILE_NAME))?;
            app.manage(database);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_database_info,
            commands::list_documents,
            commands::add_document,
            commands::update_document_metadata,
            commands::read_document_file,
            commands::relink_document,
            commands::remove_document,
            commands::get_reading_progress,
            commands::save_reading_progress,
            commands::list_bookmarks,
            commands::add_bookmark,
            commands::remove_bookmark,
            commands::get_page_translation,
            commands::save_page_translation,
            commands::list_translated_pages,
            commands::get_summary,
            commands::save_summary,
            commands::list_summaries,
            commands::export_backup,
            commands::import_backup,
            commands::list_annotations,
            commands::create_annotation,
            commands::update_annotation,
            commands::delete_annotation,
            commands::restore_annotation,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
