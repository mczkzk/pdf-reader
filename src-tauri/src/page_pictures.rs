//! Pictures of pages, handed to an outside AI through the clipboard.
//!
//! One picture can be copied as such, but several cannot. So each page is saved as a file in a
//! folder of the app's own, and the files are copied the way Finder copies files: pasting them
//! into a chat attaches them all.

use std::path::PathBuf;

use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};

fn folder(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| AppError::AppDataDir(e.to_string()))?
        .join("pages-to-ask");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// Removes the pictures of the last question, so the next one starts empty.
#[tauri::command]
pub fn clear_page_pictures(app: AppHandle) -> AppResult<()> {
    let dir = folder(&app)?;
    for entry in std::fs::read_dir(&dir)? {
        let path = entry?.path();
        if path.extension().is_some_and(|e| e == "png") {
            std::fs::remove_file(path)?;
        }
    }
    Ok(())
}

/// Saves one page's picture (PNG bytes as the request body, the page number in the `x-page`
/// header). The file name is made here from the number, never taken from the caller.
#[tauri::command]
pub fn save_page_picture(app: AppHandle, request: Request<'_>) -> AppResult<()> {
    let page: u32 = request
        .headers()
        .get("x-page")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .ok_or_else(|| AppError::BadRequest("x-page".into()))?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(AppError::BadRequest("body".into()));
    };
    if !bytes.starts_with(b"\x89PNG") {
        return Err(AppError::BadRequest("png".into()));
    }
    std::fs::write(folder(&app)?.join(file_name(page)), bytes)?;
    Ok(())
}

/// Copies the saved pictures, in page order. Returns how many there were.
/// With `text`, that goes on the clipboard too, for a chat that cannot be opened with the
/// question already typed in: one paste then brings both.
#[tauri::command]
pub fn copy_page_pictures(app: AppHandle, text: Option<String>) -> AppResult<usize> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(folder(&app)?)?
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|path| path.extension().is_some_and(|e| e == "png"))
        .collect();
    files.sort();
    copy_files(&files, text.as_deref())?;
    Ok(files.len())
}

/// Zero-padded, so sorting by name is sorting by page.
fn file_name(page: u32) -> String {
    format!("page-{page:05}.png")
}

#[cfg(target_os = "macos")]
fn copy_files(files: &[PathBuf], text: Option<&str>) -> AppResult<()> {
    use objc2::rc::Retained;
    use objc2::runtime::ProtocolObject;
    use objc2_app_kit::{NSPasteboard, NSPasteboardWriting};
    use objc2_foundation::{NSArray, NSString, NSURL};

    // The text goes first: a file also offers its path as text, and what pastes as text is
    // taken from the first thing on the clipboard.
    let mut items: Vec<Retained<ProtocolObject<dyn NSPasteboardWriting>>> = Vec::new();
    if let Some(text) = text {
        items.push(ProtocolObject::from_retained(NSString::from_str(text)));
    }
    for path in files {
        let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
        items.push(ProtocolObject::from_retained(url));
    }
    let pasteboard = NSPasteboard::generalPasteboard();
    pasteboard.clearContents();
    if pasteboard.writeObjects(&NSArray::from_retained_slice(&items)) {
        Ok(())
    } else {
        Err(AppError::Clipboard)
    }
}

#[cfg(not(target_os = "macos"))]
fn copy_files(_files: &[PathBuf], _text: Option<&str>) -> AppResult<()> {
    Err(AppError::Clipboard)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_names_sort_in_page_order() {
        let mut names = vec![file_name(120), file_name(9), file_name(34)];
        names.sort();
        assert_eq!(names, [file_name(9), file_name(34), file_name(120)]);
    }
}
