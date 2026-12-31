mod commands;
mod content_hash;
mod db;
mod error;
mod kindle;
// Public only for its test, which needs a main thread of its own.
#[doc(hidden)]
pub mod mac_translation;
mod page_pictures;
mod settings;

use tauri::{Emitter, Manager};

use crate::db::{DB_FILE_NAME, Database};
use crate::error::AppError;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .manage(commands::OpenedFiles::default())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| AppError::AppDataDir(e.to_string()))?;
            let database = Database::open(&data_dir.join(DB_FILE_NAME))?;
            app.manage(database);
            app.manage(settings::Settings::at(
                data_dir.join(settings::SETTINGS_FILE_NAME),
            ));
            kindle::setup(app.handle(), &data_dir)?;
            if let Some(window) = app.get_webview_window("main") {
                fit_to_screen(&window);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if !matches!(event, tauri::WindowEvent::Destroyed) {
                return;
            }
            let app = window.app_handle();
            if window.label() == kindle::WINDOW_LABEL {
                kindle::window_closed(app);
            } else if let Some(kindle) = app.get_webview_window(kindle::WINDOW_LABEL) {
                // Left alone, it would keep the app running with no way back to the library.
                let _ = kindle.close();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_documents,
            commands::add_document,
            commands::take_opened_files,
            commands::update_document_metadata,
            commands::read_document_file,
            commands::compare_document_file,
            commands::relink_document,
            commands::set_document_language,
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
            commands::list_covers,
            commands::save_cover,
            page_pictures::clear_page_pictures,
            page_pictures::save_page_picture,
            page_pictures::copy_page_pictures,
            mac_translation::translate_with_mac,
            kindle::open_kindle_window,
            kindle::pick_kindle_window,
            kindle::read_kindle_page,
            kindle::stop_kindle,
            kindle::recall_kindle_translations,
            kindle::keep_kindle_translation,
            kindle::recall_kindle_notes,
            kindle::keep_kindle_notes,
            commands::export_backup,
            commands::import_backup,
            commands::auto_backup,
            commands::get_auto_backup_choice,
            commands::set_auto_backup_folder,
            commands::list_annotations,
            commands::create_annotation,
            commands::update_annotation,
            commands::delete_annotation,
            commands::restore_annotation,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            // A PDF opened with this app from Finder ("Open With", a double click, a file
            // dropped on the Dock icon), also while the app is already running.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                let paths = urls
                    .iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .map(|path| path.to_string_lossy().into_owned());
                app.state::<commands::OpenedFiles>().add(paths);
                // The window may not be listening yet when the app is started by opening a
                // file; it then asks for the files itself once it is up (`take_opened_files`).
                let _ = app.emit(commands::FILES_OPENED_EVENT, ());
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}

/// Sizes the window from the screen it opens on: wide enough for the page with its side columns,
/// without filling the screen. A fixed size is too small on a large monitor and too large on a
/// laptop. Left at the configured size if the screen cannot be measured.
fn fit_to_screen(window: &tauri::WebviewWindow) {
    const WIDTH_SHARE: f64 = 0.6;
    const HEIGHT_SHARE: f64 = 0.85;
    // A normal monitor gets a larger share than an ultra-wide one, down to this width.
    const MIN_WIDTH: f64 = 1280.0;

    let Ok(Some(monitor)) = window.current_monitor() else {
        return;
    };
    let screen = monitor.size().to_logical::<f64>(monitor.scale_factor());
    let width = (screen.width * WIDTH_SHARE)
        .max(MIN_WIDTH)
        .min(screen.width * 0.95);
    let height = screen.height * HEIGHT_SHARE;
    let _ = window.set_size(tauri::LogicalSize::new(width, height));
    let _ = window.center();
}
