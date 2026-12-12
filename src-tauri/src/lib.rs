mod commands;
mod db;
mod error;

use tauri::Manager;

use crate::db::{DB_FILE_NAME, Database};
use crate::error::AppError;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
        .invoke_handler(tauri::generate_handler![commands::get_database_info])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
