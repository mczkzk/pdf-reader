//! The words in a picture, read on this Mac by Apple's Vision.

use objc2::AllocAnyThread;
use objc2::rc::Retained;
use objc2_core_video::{CVPixelBuffer, CVPixelBufferGetHeight, CVPixelBufferGetWidth};
use objc2_foundation::{NSArray, NSDictionary, NSString};
use objc2_vision::{
    VNImageRequestHandler, VNRecognizeTextRequest, VNRequest, VNRequestTextRecognitionLevel,
};
use serde::Serialize;

use super::error::KindleError;

/// A line of text as Vision found it, in pixels from the top left of the picture. One line on
/// the page can come in several pieces.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecognizedLine {
    pub text: String,
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecognizedPage {
    pub width: f64,
    pub height: f64,
    pub lines: Vec<RecognizedLine>,
}

/// Takes a few tenths of a second, but about half a minute the very first time after the app is
/// installed or updated, while macOS prepares the model.
pub fn recognize(picture: &CVPixelBuffer) -> Result<RecognizedPage, KindleError> {
    let width = CVPixelBufferGetWidth(picture) as f64;
    let height = CVPixelBufferGetHeight(picture) as f64;
    let request = VNRecognizeTextRequest::new();
    request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
    request.setRecognitionLanguages(&NSArray::from_retained_slice(&[NSString::from_str(
        "en-US",
    )]));
    request.setUsesLanguageCorrection(true);
    // SAFETY: the picture outlives the handler, and no options are passed.
    let handler = unsafe {
        VNImageRequestHandler::initWithCVPixelBuffer_options(
            VNImageRequestHandler::alloc(),
            picture,
            &NSDictionary::new(),
        )
    };
    let requests: Retained<NSArray<VNRequest>> =
        NSArray::from_retained_slice(&[Retained::into_super(Retained::into_super(
            request.clone(),
        ))]);
    handler
        .performRequests_error(&requests)
        .map_err(|e| KindleError::Recognition(e.localizedDescription().to_string()))?;

    let lines = request
        .results()
        .map(|found| found.to_vec())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|line| {
            let text = line.topCandidates(1).firstObject()?.string().to_string();
            // SAFETY: a plain read. The box is in shares of the picture, from its bottom left.
            let place = unsafe { line.boundingBox() };
            Some(RecognizedLine {
                text,
                left: place.origin.x * width,
                top: (1.0 - place.origin.y - place.size.height) * height,
                width: place.size.width * width,
                height: place.size.height * height,
            })
        })
        .collect();
    Ok(RecognizedPage {
        width,
        height,
        lines,
    })
}
