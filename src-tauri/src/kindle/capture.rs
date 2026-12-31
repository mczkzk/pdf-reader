//! The picture of the Kindle window, through macOS's own window chooser.
//!
//! The reader picks the window in a chooser that macOS draws, and macOS then hands over that one
//! window. So the app never holds the "Screen Recording" permission, which would open every
//! window and the whole screen to it. That only works for a continuous stream: asking for single
//! pictures (`SCScreenshotManager`) is refused without the permission even after a pick.
//!
//! Only the newest picture is kept, in memory, and nothing is written to disk.

use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};
use std::time::{Duration, Instant};

use block2::RcBlock;
use dispatch2::{DispatchQueue, DispatchRetained};
use objc2::rc::Retained;
use objc2::runtime::{NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{AllocAnyThread, DefinedClass, define_class, msg_send};
use objc2_core_foundation::CFRetained;
use objc2_core_media::{CMSampleBuffer, CMTime};
use objc2_core_video::{
    CVPixelBuffer, CVPixelBufferGetBaseAddress, CVPixelBufferGetBytesPerRow,
    CVPixelBufferGetHeight, CVPixelBufferGetWidth, CVPixelBufferLockBaseAddress,
    CVPixelBufferLockFlags, CVPixelBufferUnlockBaseAddress, kCVPixelFormatType_32BGRA,
    kCVReturnSuccess,
};
use objc2_foundation::{NSError, NSOperatingSystemVersion, NSProcessInfo};
use objc2_screen_capture_kit::{
    SCContentFilter, SCContentSharingPicker, SCContentSharingPickerConfiguration,
    SCContentSharingPickerMode, SCContentSharingPickerObserver, SCShareableContentStyle, SCStream,
    SCStreamConfiguration, SCStreamDelegate, SCStreamOutput, SCStreamOutputType,
};

use super::error::KindleError;
use super::turns::{Sketch, Turns};

/// Kindle for Mac, as macOS identifies it. A window of any other app is turned down.
const KINDLE_BUNDLE_ID: &str = "com.amazon.Lassen";

/// Answers one request to pick a window: its title once it is being watched, or `None` when the
/// reader closed the chooser.
pub type Answer = Box<dyn FnOnce(Result<Option<String>, KindleError>) + Send>;

/// A picture of the window.
pub struct Frame(pub CFRetained<CVPixelBuffer>);
// SAFETY: a pixel buffer is reference counted across threads, and this one is only read.
unsafe impl Send for Frame {}

struct Running {
    stream: Retained<SCStream>,
    frame: Option<Frame>,
    /// When the stream last gave any sign of life, with a new picture or without.
    last_sign: Instant,
    turns: Turns,
}

#[derive(Default)]
struct State {
    observer: Option<Retained<Observer>>,
    answer: Option<Answer>,
    running: Option<Running>,
}
// SAFETY: ScreenCaptureKit's objects are called from any thread (its own callbacks come on
// several), and the lock around this lets only one thread in at a time.
unsafe impl Send for State {}

pub struct KindleWindow {
    state: Mutex<State>,
    /// Called when the watching ends without the reader having stopped it here: Kindle was
    /// closed, or it was stopped from the menu bar.
    on_end: Box<dyn Fn() + Send + Sync>,
    /// Called when the window shows something else, most often another page.
    on_turn: Box<dyn Fn() + Send + Sync>,
}

impl KindleWindow {
    pub fn new(
        on_end: impl Fn() + Send + Sync + 'static,
        on_turn: impl Fn() + Send + Sync + 'static,
    ) -> Arc<Self> {
        Arc::new(Self {
            state: Mutex::default(),
            on_end: Box::new(on_end),
            on_turn: Box::new(on_turn),
        })
    }

    /// Opens the chooser. Must be called on the main thread, where macOS draws it.
    pub fn pick(self: &Arc<Self>, answer: Answer) {
        if !mac_is_new_enough() {
            return answer(Err(KindleError::MacTooOld));
        }
        // SAFETY: plain calls into ScreenCaptureKit with objects that are alive here.
        let picker = unsafe { SCContentSharingPicker::sharedPicker() };
        let earlier = {
            let mut state = self.lock();
            if state.observer.is_none() {
                let observer = Observer::new(Arc::downgrade(self));
                unsafe { picker.addObserver(ProtocolObject::from_ref(&*observer)) };
                state.observer = Some(observer);
            }
            state.answer.replace(answer)
        };
        // Asked again while the chooser was open: the first request is over.
        if let Some(earlier) = earlier {
            earlier(Ok(None));
        }
        unsafe {
            let config = SCContentSharingPickerConfiguration::new();
            config.setAllowedPickerModes(SCContentSharingPickerMode::SingleWindow);
            // The window watched is never swapped for another behind the app's back.
            config.setAllowsChangingSelectedContent(false);
            picker.setDefaultConfiguration(&config);
            picker.setActive(true);
            picker.presentPickerUsingContentStyle(SCShareableContentStyle::Window);
        }
    }

    /// Stops watching, and forgets a chooser still open: a pick made in it later is ignored.
    pub fn stop(&self) {
        let running = self.lock().running.take();
        if let Some(running) = running {
            end(&running.stream);
        }
        self.answer(Ok(None));
        put_chooser_away();
    }

    /// How long nothing has come from the window, not even word that it looks the same.
    pub fn silence(&self) -> Option<Duration> {
        self.lock().running.as_ref().map(|r| r.last_sign.elapsed())
    }

    /// The newest picture of the window, or `None` before the first one.
    pub fn frame(&self) -> Result<Option<Frame>, KindleError> {
        let state = self.lock();
        let running = state.running.as_ref().ok_or(KindleError::NotWatching)?;
        Ok(running.frame.as_ref().map(|f| Frame(f.0.clone())))
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        // Nothing here is left half-changed by a panic, so the state is still good.
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn answer(&self, result: Result<Option<String>, KindleError>) {
        let answer = self.lock().answer.take();
        if let Some(answer) = answer {
            answer(result);
        }
    }

    fn picked(self: &Arc<Self>, filter: &SCContentFilter) {
        // Only a pick this app is waiting for counts.
        if self.lock().answer.is_none() {
            return;
        }
        let Some(title) = kindle_window_title(filter) else {
            return self.answer(Err(KindleError::NotKindle));
        };
        if let Err(error) = self.watch(filter, title) {
            self.answer(Err(error));
        }
    }

    fn watch(self: &Arc<Self>, filter: &SCContentFilter, title: String) -> Result<(), KindleError> {
        let observer = self
            .lock()
            .observer
            .clone()
            .ok_or(KindleError::NotWatching)?;
        let queue: DispatchRetained<DispatchQueue> = DispatchQueue::new("kindle-window", None);
        // SAFETY: plain calls into ScreenCaptureKit with objects that are alive here.
        let stream = unsafe {
            let config = SCStreamConfiguration::new();
            let size = filter.contentRect().size;
            let scale = f64::from(filter.pointPixelScale());
            config.setWidth((size.width * scale) as usize);
            config.setHeight((size.height * scale) as usize);
            config.setShowsCursor(false);
            // As `Sketch` expects it.
            config.setPixelFormat(kCVPixelFormatType_32BGRA);
            // Twice a second at most: a page of a book does not change faster than it is read.
            config.setMinimumFrameInterval(CMTime::new(1, 2));
            let stream = SCStream::initWithFilter_configuration_delegate(
                SCStream::alloc(),
                filter,
                &config,
                Some(ProtocolObject::from_ref(&*observer)),
            );
            stream
                .addStreamOutput_type_sampleHandlerQueue_error(
                    ProtocolObject::from_ref(&*observer),
                    SCStreamOutputType::Screen,
                    Some(&queue),
                )
                .map_err(|e| KindleError::Capture(e.localizedDescription().to_string()))?;
            stream
        };
        let earlier = self.lock().running.replace(Running {
            stream: stream.clone(),
            frame: None,
            last_sign: Instant::now(),
            turns: Turns::default(),
        });
        if let Some(earlier) = earlier {
            end(&earlier.stream);
        }

        let this = Arc::downgrade(self);
        let started = RcBlock::new(move |error: *mut NSError| {
            let Some(this) = this.upgrade() else { return };
            // SAFETY: macOS passes either null or a live error.
            match unsafe { error.as_ref() } {
                None => this.answer(Ok(Some(title.clone()))),
                Some(error) => {
                    this.lock().running = None;
                    this.answer(Err(KindleError::Capture(
                        error.localizedDescription().to_string(),
                    )));
                }
            }
        });
        unsafe { stream.startCaptureWithCompletionHandler(Some(&started)) };
        Ok(())
    }

    fn received(&self, stream: &SCStream, picture: Option<CFRetained<CVPixelBuffer>>) {
        // Made before taking the lock, which the rest of the app may be waiting for.
        let sketch = picture.as_deref().and_then(sketch);
        let mut state = self.lock();
        // A stream just replaced or stopped may still deliver what it had under way.
        let Some(running) = state.running.as_mut().filter(|r| *r.stream == *stream) else {
            return;
        };
        running.last_sign = Instant::now();
        if let Some(picture) = picture {
            running.frame = Some(Frame(picture));
        }
        let turned = running.turns.next(sketch);
        drop(state);
        if turned {
            (self.on_turn)();
        }
    }

    /// The window was closed, or macOS ended the stream.
    fn ended(&self, stream: &SCStream, still_open: bool) {
        let running = {
            let mut state = self.lock();
            if !state.running.as_ref().is_some_and(|r| *r.stream == *stream) {
                return;
            }
            state.running.take()
        };
        if let Some(running) = running.filter(|_| still_open) {
            end(&running.stream);
        }
        put_chooser_away();
        (self.on_end)();
    }
}

fn sketch(picture: &CVPixelBuffer) -> Option<Sketch> {
    // SAFETY: the pixels are only read between locking and unlocking, within the size that the
    // buffer itself gives.
    unsafe {
        let flags = CVPixelBufferLockFlags::ReadOnly;
        if CVPixelBufferLockBaseAddress(picture, flags) != kCVReturnSuccess {
            return None;
        }
        let (width, height) = (
            CVPixelBufferGetWidth(picture),
            CVPixelBufferGetHeight(picture),
        );
        let stride = CVPixelBufferGetBytesPerRow(picture);
        let start = CVPixelBufferGetBaseAddress(picture).cast::<u8>();
        let sketch = (!start.is_null()).then(|| {
            let pixels = std::slice::from_raw_parts(start, stride * height);
            Sketch::new(pixels, width, height, stride)
        });
        CVPixelBufferUnlockBaseAddress(picture, flags);
        sketch
    }
}

fn end(stream: &SCStream) {
    // SAFETY: stopping a stream that has already stopped only reports an error, which is ignored.
    unsafe { stream.stopCaptureWithCompletionHandler(None) };
}

/// Left active, macOS would go on offering the chooser for this app in the menu bar.
fn put_chooser_away() {
    if mac_is_new_enough() {
        // SAFETY: a plain call on the one shared chooser.
        unsafe { SCContentSharingPicker::sharedPicker().setActive(false) };
    }
}

/// What a picked window belongs to can only be asked from this version on.
fn mac_is_new_enough() -> bool {
    NSProcessInfo::processInfo().isOperatingSystemAtLeastVersion(NSOperatingSystemVersion {
        majorVersion: 15,
        minorVersion: 2,
        patchVersion: 0,
    })
}

/// The title of the picked window if it is one window of Kindle, and `None` for anything else.
fn kindle_window_title(filter: &SCContentFilter) -> Option<String> {
    // SAFETY: plain reads; the version they need is checked before the chooser opens.
    unsafe {
        let windows = filter.includedWindows();
        if filter.style() != SCShareableContentStyle::Window || windows.count() != 1 {
            return None;
        }
        let window = windows.objectAtIndex(0);
        let app = window.owningApplication()?;
        if app.bundleIdentifier().to_string() != KINDLE_BUNDLE_ID {
            return None;
        }
        Some(window.title().map(|t| t.to_string()).unwrap_or_default())
    }
}

define_class!(
    /// Receives what macOS reports: the reader's pick, the pictures, and the end of the stream.
    // SAFETY: NSObject has no subclassing requirements, and this type does not implement Drop.
    #[unsafe(super(NSObject))]
    #[name = "PdfReaderKindleObserver"]
    #[ivars = Weak<KindleWindow>]
    struct Observer;

    unsafe impl NSObjectProtocol for Observer {}

    unsafe impl SCContentSharingPickerObserver for Observer {
        #[unsafe(method(contentSharingPicker:didCancelForStream:))]
        unsafe fn cancelled(&self, _picker: &SCContentSharingPicker, _stream: Option<&SCStream>) {
            if let Some(window) = self.ivars().upgrade() {
                window.answer(Ok(None));
            }
        }

        #[unsafe(method(contentSharingPicker:didUpdateWithFilter:forStream:))]
        unsafe fn picked(
            &self,
            _picker: &SCContentSharingPicker,
            filter: &SCContentFilter,
            _stream: Option<&SCStream>,
        ) {
            if let Some(window) = self.ivars().upgrade() {
                window.picked(filter);
            }
        }

        #[unsafe(method(contentSharingPickerStartDidFailWithError:))]
        unsafe fn picker_failed(&self, error: &NSError) {
            if let Some(window) = self.ivars().upgrade() {
                window.answer(Err(KindleError::Picker(
                    error.localizedDescription().to_string(),
                )));
            }
        }
    }

    unsafe impl SCStreamOutput for Observer {
        #[unsafe(method(stream:didOutputSampleBuffer:ofType:))]
        unsafe fn output(
            &self,
            stream: &SCStream,
            sample: &CMSampleBuffer,
            _kind: SCStreamOutputType,
        ) {
            if let Some(window) = self.ivars().upgrade() {
                window.received(stream, unsafe { sample.image_buffer() });
            }
        }
    }

    unsafe impl SCStreamDelegate for Observer {
        #[unsafe(method(stream:didStopWithError:))]
        unsafe fn stopped(&self, stream: &SCStream, _error: &NSError) {
            if let Some(window) = self.ivars().upgrade() {
                window.ended(stream, false);
            }
        }

        // The last watched window was closed. The stream itself would wait for it to come back.
        #[unsafe(method(streamDidBecomeInactive:))]
        unsafe fn inactive(&self, stream: &SCStream) {
            if let Some(window) = self.ivars().upgrade() {
                window.ended(stream, true);
            }
        }
    }
);

impl Observer {
    fn new(window: Weak<KindleWindow>) -> Retained<Self> {
        let this = Self::alloc().set_ivars(window);
        // SAFETY: NSObject's plain initializer.
        unsafe { msg_send![super(this), init] }
    }
}
