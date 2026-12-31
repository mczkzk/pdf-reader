// Shown to the reader as they are, like the texts in src/error.rs.
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum KindleError {
    #[error("Kindle の画面を読み取るには、macOS 15.2 以降が必要です")]
    MacTooOld,

    #[error("選ばれたのは Kindle のウィンドウではありません。何も読み取っていません")]
    NotKindle,

    #[error("ウィンドウの選択画面を開けませんでした: {0}")]
    Picker(String),

    #[error("Kindle の画面を受け取れませんでした: {0}")]
    Capture(String),

    #[error("Kindle のウィンドウが選ばれていません")]
    NotWatching,

    #[error(
        "Kindle の画面が届いていません。最小化したり隠したりしている場合は、表示してからもう一度試してください"
    )]
    NotShown,

    #[error("画面の文字を読み取れませんでした: {0}")]
    Recognition(String),
}
