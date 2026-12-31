//! Reading the page shown in Kindle for Mac, in a window of its own beside Kindle.
//!
//! Kept apart from the PDF side: nothing here touches the library. Neither the pictures nor the
//! words read from them are saved, only the translations and
//! the notes (`memory`).

mod capture;
mod error;
mod memory;
mod recognize;
mod turns;

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::error::{AppError, AppResult};
use capture::{Frame, KindleWindow};
pub use error::KindleError;
use memory::{Memory, Note};
use recognize::RecognizedPage;

/// The window showing the translation. Mirrored in src/main.tsx.
pub const WINDOW_LABEL: &str = "kindle";
/// Sent to that window when the watching ends by itself.
const ENDED_EVENT: &str = "kindle-ended";
/// Sent to that window when Kindle shows something else, most often another page.
const TURNED_EVENT: &str = "kindle-turned";
/// Tells the main window whether a page is being translated (`true` comes from the translation
/// window itself), so that its own work with the AI makes room.
const TRANSLATING_EVENT: &str = "kindle-translating";

/// While a window is in sight, word of it comes about every half second even if nothing changes
/// (measured). Longer than this, and the last picture may no longer be what the reader sees.
const TOO_SILENT: Duration = Duration::from_secs(3);
const FIRST_PICTURE_TRIES: u32 = 20;
const FIRST_PICTURE_WAIT: Duration = Duration::from_millis(100);

type Watched = Arc<KindleWindow>;

pub fn setup(app: &AppHandle, data_dir: &Path) -> AppResult<()> {
    app.manage(Memory::open(&data_dir.join(memory::FILE_NAME))?);
    let tell = |event: &'static str| {
        let app = app.clone();
        move || {
            let _ = app.emit_to(WINDOW_LABEL, event, ());
        }
    };
    app.manage(KindleWindow::new(tell(ENDED_EVENT), tell(TURNED_EVENT)));
    Ok(())
}

/// The translation window is gone: nothing goes on looking at Kindle, or waiting for it.
pub fn window_closed(app: &AppHandle) {
    app.state::<Watched>().stop();
    let _ = app.emit(TRANSLATING_EVENT, false);
}

/// Opens the translation window, or brings it to the front.
#[tauri::command]
pub async fn open_kindle_window(app: AppHandle) -> AppResult<()> {
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        window.unminimize()?;
        window.set_focus()?;
        return Ok(());
    }
    // Narrow, to stand beside Kindle.
    WebviewWindowBuilder::new(&app, WINDOW_LABEL, WebviewUrl::default())
        .title("Kindle の翻訳")
        .inner_size(440.0, 820.0)
        .min_inner_size(320.0, 360.0)
        .build()?;
    Ok(())
}

/// Lets the reader pick the Kindle window. Answers its title, or `None` if they changed their mind.
#[tauri::command]
pub async fn pick_kindle_window(
    app: AppHandle,
    watched: State<'_, Watched>,
) -> AppResult<Option<String>> {
    let (send, receive) = std::sync::mpsc::channel();
    let window = watched.inner().clone();
    app.run_on_main_thread(move || {
        window.pick(Box::new(move |result| {
            let _ = send.send(result);
        }));
    })?;
    let title = blocking(move || {
        receive
            .recv()
            .unwrap_or_else(|e| Err(KindleError::Picker(e.to_string())))
    })
    .await?;

    if title.is_some() {
        // The first reading after an install takes macOS half a minute to get ready for, so it
        // is done now, while the reader is finding their page. What it reads is thrown away.
        let window = watched.inner().clone();
        tauri::async_runtime::spawn_blocking(move || {
            if let Ok(frame) = newest_frame(&window) {
                let _ = recognize::recognize(&frame.0);
            }
        });
    }
    Ok(title)
}

/// The words on the page Kindle shows now.
#[tauri::command]
pub async fn read_kindle_page(watched: State<'_, Watched>) -> AppResult<RecognizedPage> {
    let window = watched.inner().clone();
    blocking(move || recognize::recognize(&newest_frame(&window)?.0)).await
}

#[tauri::command]
pub fn stop_kindle(watched: State<'_, Watched>) {
    watched.stop();
}

/// For each paragraph its saved translations, one per sentence, or `None`.
#[tauri::command]
pub fn recall_kindle_translations(
    memory: State<'_, Memory>,
    paragraphs: Vec<String>,
) -> AppResult<Vec<Option<Vec<String>>>> {
    paragraphs.iter().map(|p| memory.recall(p)).collect()
}

#[tauri::command]
pub fn keep_kindle_translation(
    memory: State<'_, Memory>,
    paragraph: String,
    model: String,
    translations: Vec<String>,
) -> AppResult<()> {
    memory.keep(&paragraph, &model, &translations)
}

/// For each paragraph its saved notes, or `None` if none were written yet.
#[tauri::command]
pub fn recall_kindle_notes(
    memory: State<'_, Memory>,
    paragraphs: Vec<String>,
) -> AppResult<Vec<Option<Vec<Note>>>> {
    paragraphs.iter().map(|p| memory.recall_notes(p)).collect()
}

#[tauri::command]
pub fn keep_kindle_notes(
    memory: State<'_, Memory>,
    paragraph: String,
    model: String,
    notes: Vec<Note>,
) -> AppResult<()> {
    memory.keep_notes(&paragraph, &model, &notes)
}

fn newest_frame(window: &KindleWindow) -> Result<Frame, KindleError> {
    for _ in 0..FIRST_PICTURE_TRIES {
        let frame = window.frame()?;
        if window.silence().is_some_and(|silence| silence > TOO_SILENT) {
            return Err(KindleError::NotShown);
        }
        if let Some(frame) = frame {
            return Ok(frame);
        }
        std::thread::sleep(FIRST_PICTURE_WAIT);
    }
    Err(KindleError::NotShown)
}

/// Runs work that takes a while where it does not hold up the rest of the app.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, KindleError> + Send + 'static,
) -> AppResult<T> {
    let result = tauri::async_runtime::spawn_blocking(work).await?;
    result.map_err(AppError::from)
}
