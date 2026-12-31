//! English to Japanese with the Mac's own translation: on this Mac, without a permission, and
//! about four times as fast as the AI (measured against qwen3:8b).

use crate::error::AppResult;

/// One translation per sentence, or `None` when this Mac cannot do it (too old, or the languages
/// were never downloaded), so that the AI does it instead.
#[tauri::command]
pub async fn translate_with_mac(sentences: Vec<String>) -> AppResult<Option<Vec<String>>> {
    Ok(tauri::async_runtime::spawn_blocking(move || translate(&sentences)).await?)
}

#[cfg(not(target_os = "macos"))]
pub fn translate(_sentences: &[String]) -> Option<Vec<String>> {
    None
}

/// Waits for the answer, which only comes while the main thread handles its events, as it does in
/// the app: never call this on the main thread.
#[cfg(target_os = "macos")]
pub fn translate(sentences: &[String]) -> Option<Vec<String>> {
    use std::ffi::{CStr, CString, c_char, c_void};
    use std::sync::mpsc::{Sender, channel};
    use std::time::Duration;

    /// A paragraph takes a second or two. Longer than this, and it will not come.
    const TOO_LONG: Duration = Duration::from_secs(30);

    unsafe extern "C" {
        /// Takes the sentences as a JSON list, copied before it returns. Calls `done` exactly
        /// once, from another thread, with `context` and a JSON list or null.
        fn mac_translate(
            input: *const c_char,
            context: *mut c_void,
            done: extern "C" fn(*mut c_void, *const c_char),
        );
    }

    extern "C" fn done(context: *mut c_void, answer: *const c_char) {
        // SAFETY: `context` is the box made below, handed back this one time; `answer` is null or
        // a text that lives until this returns.
        let (send, answer) = unsafe {
            (
                Box::from_raw(context.cast::<Sender<Option<String>>>()),
                (!answer.is_null()).then(|| CStr::from_ptr(answer).to_string_lossy().into_owned()),
            )
        };
        // Nobody waits any more if it took too long.
        let _ = send.send(answer);
    }

    let input = CString::new(serde_json::json!(sentences).to_string()).ok()?;
    let (send, receive) = channel::<Option<String>>();
    // SAFETY: as described at the declaration above.
    unsafe {
        mac_translate(input.as_ptr(), Box::into_raw(Box::new(send)).cast(), done);
    }
    let answer = receive.recv_timeout(TOO_LONG).ok()??;
    let translations: Vec<String> = serde_json::from_str(&answer).ok()?;
    (translations.len() == sentences.len()).then_some(translations)
}
