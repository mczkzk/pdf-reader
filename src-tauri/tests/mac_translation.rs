//! Really translates, where the Mac can. To read what comes out:
//! cargo test --test mac_translation

#[cfg(not(target_os = "macos"))]
fn main() {}

#[cfg(target_os = "macos")]
fn main() {
    std::thread::spawn(|| {
        let result = std::panic::catch_unwind(check);
        std::process::exit(if result.is_ok() { 0 } else { 1 });
    });
    dispatch2::dispatch_main();
}

#[cfg(target_os = "macos")]
fn check() {
    use pdf_reader_lib::mac_translation::translate;

    let paragraphs: [&[&str]; 5] = [
        &["Good morning.", "•", "The \"cat\" sleeps."],
        &[
            "• Assume we have 1億 daily active users.",
            "It costs $1200万 per year.",
        ],
        &["The cat waits by the door because its dinner is late (by 5-10 minutes)."],
        &["Pages per shelf = 1200万 / 40 = 300,000"],
        &["Friend A"],
    ];
    for paragraph in paragraphs {
        let sentences: Vec<String> = paragraph.iter().map(|s| s.to_string()).collect();
        let start = std::time::Instant::now();
        let translations = translate(&sentences);
        let took = start.elapsed();
        println!("{took:.2?} {translations:?}");
        match translations {
            Some(translations) => {
                assert_eq!(translations.len(), sentences.len());
                assert!(translations.iter().all(|t| !t.is_empty()));
            }
            // Without the languages the answer is no, but it comes at once.
            None => assert!(took.as_secs() < 10, "no answer came"),
        }
    }
}
