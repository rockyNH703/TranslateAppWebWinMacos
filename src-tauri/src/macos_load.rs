//! macOS: `WKWebView` has no error page of its own. When a page of the web app fails to load (no network, DNS, TLS) the
//! window silently stays where it was, and an HTTP 5xx from the edge or the tunnel shows that raw error page. Like the
//! `WebView2` handler on Windows (`shell.rs`), the window then goes to Verba's own page (`shell::error_page`).
//!
//! wry owns the webview's navigation delegate (the navigation guard, page-load events, downloads) and implements none
//! of the failure callbacks. This delegate sits in front of it: it handles the response policy and the two failure
//! callbacks, and forwards every other message to wry's delegate unchanged.

use std::cell::Cell;

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject, Sel};
use objc2::{define_class, msg_send, sel, DefinedClass, MainThreadMarker, MainThreadOnly};
use objc2_foundation::{
    NSError, NSHTTPURLResponse, NSURLErrorCancelled, NSURLErrorDomain, NSURLErrorFailingURLErrorKey, NSURL,
};
use objc2_web_kit::{WKNavigation, WKNavigationDelegate, WKNavigationResponse, WKNavigationResponsePolicy, WKWebView};
use tauri::{Url, WebviewWindow};

use crate::shell::{error_page, load_failed};

struct Ivars {
    /// wry's delegate: everything this one doesn't handle goes there.
    wry: Retained<ProtocolObject<dyn WKNavigationDelegate>>,
    frontend: Url,
    window: WebviewWindow,
    /// Consecutive failed loads (sets how long the error page waits before its first retry).
    failures: Cell<u32>,
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Ivars]
    struct LoadFailureDelegate;

    impl LoadFailureDelegate {
        // WebKit asks once, when the delegate is set, which callbacks exist: this one's and wry's…
        #[unsafe(method(respondsToSelector:))]
        fn responds_to_selector(&self, selector: Sel) -> bool {
            // SAFETY: NSObject's own respondsToSelector:, with a valid selector.
            let own: bool = unsafe { msg_send![super(self), respondsToSelector: selector] };
            own || self.ivars().wry.respondsToSelector(selector)
        }

        // …and the runtime hands every callback this class doesn't implement to wry's delegate.
        #[unsafe(method(forwardingTargetForSelector:))]
        fn forwarding_target_for_selector(&self, _selector: Sel) -> *mut AnyObject {
            Retained::as_ptr(&self.ivars().wry).cast::<AnyObject>().cast_mut()
        }
    }

    unsafe impl NSObjectProtocol for LoadFailureDelegate {}

    unsafe impl WKNavigationDelegate for LoadFailureDelegate {
        #[unsafe(method(webView:decidePolicyForNavigationResponse:decisionHandler:))]
        fn decide_policy_for_navigation_response(
            &self,
            webview: &WKWebView,
            navigation_response: &WKNavigationResponse,
            decision_handler: &block2::DynBlock<dyn Fn(WKNavigationResponsePolicy)>,
        ) {
            if self.server_failed(navigation_response) {
                decision_handler.call((WKNavigationResponsePolicy::Cancel,));
                return;
            }
            let wry = &*self.ivars().wry;
            if !wry.respondsToSelector(sel!(webView:decidePolicyForNavigationResponse:decisionHandler:)) {
                // WebKit's own default when a delegate has no response policy.
                decision_handler.call((WKNavigationResponsePolicy::Allow,));
                return;
            }
            // SAFETY: wry's delegate implements this callback (checked above); the arguments are WebKit's own.
            unsafe {
                let _: () = msg_send![
                    wry,
                    webView: webview,
                    decidePolicyForNavigationResponse: navigation_response,
                    decisionHandler: decision_handler
                ];
            }
        }

        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn did_fail_provisional_navigation(&self, webview: &WKWebView, navigation: Option<&WKNavigation>, error: &NSError) {
            self.navigation_failed(error);
            // wry implements none of the failure callbacks today; pass them on should a later version.
            let wry = &*self.ivars().wry;
            if wry.respondsToSelector(sel!(webView:didFailProvisionalNavigation:withError:)) {
                // SAFETY: wry's delegate implements this callback (checked above); the arguments are WebKit's own.
                unsafe {
                    let _: () = msg_send![wry, webView: webview, didFailProvisionalNavigation: navigation, withError: error];
                }
            }
        }

        #[unsafe(method(webView:didFailNavigation:withError:))]
        fn did_fail_navigation(&self, webview: &WKWebView, navigation: Option<&WKNavigation>, error: &NSError) {
            self.navigation_failed(error);
            let wry = &*self.ivars().wry;
            if wry.respondsToSelector(sel!(webView:didFailNavigation:withError:)) {
                // SAFETY: as above.
                unsafe {
                    let _: () = msg_send![wry, webView: webview, didFailNavigation: navigation, withError: error];
                }
            }
        }
    }
);

impl LoadFailureDelegate {
    /// The page, when `url` is an address of the web app itself (a link the guard sends to the browser never counts).
    fn own_page(&self, url: Option<Retained<NSURL>>) -> Option<Url> {
        let url = Url::parse(&url?.absoluteString()?.to_string()).ok()?;
        (url.origin() == self.ivars().frontend.origin()).then_some(url)
    }

    /// A main-frame response from the web app with HTTP 5xx: shows Verba's page instead (true). Any other answer from
    /// the web app ends a run of failures.
    fn server_failed(&self, navigation_response: &WKNavigationResponse) -> bool {
        // SAFETY: plain property reads on the response WebKit just passed.
        let (main_frame, response) = unsafe { (navigation_response.isForMainFrame(), navigation_response.response()) };
        if !main_frame {
            return false;
        }
        let Some(page) = self.own_page(response.URL()) else { return false };
        let status = response
            .downcast_ref::<NSHTTPURLResponse>()
            .map_or(0, |http| i32::try_from(http.statusCode()).unwrap_or(0));
        if load_failed(true, false, status) {
            self.show_error_page(&page);
            return true;
        }
        self.ivars().failures.set(0);
        false
    }

    /// A main-frame load that ended in a network error. A cancelled one (a newer navigation) and `WebKit`'s own errors
    /// (the guard or the response policy stopping it, "frame load interrupted") are not failures.
    fn navigation_failed(&self, error: &NSError) {
        // SAFETY: NSURLErrorDomain and NSURLErrorFailingURLErrorKey are Foundation constants, always initialised.
        let (network, key) = unsafe { (error.domain().isEqualToString(NSURLErrorDomain), NSURLErrorFailingURLErrorKey) };
        if !load_failed(false, !network || error.code() == NSURLErrorCancelled, 0) {
            return;
        }
        let failed_url = error.userInfo().objectForKey(key).and_then(|url| url.downcast::<NSURL>().ok());
        if let Some(page) = self.own_page(failed_url) {
            self.show_error_page(&page);
        }
    }

    fn show_error_page(&self, page: &Url) {
        let failures = &self.ivars().failures;
        failures.set(failures.get().saturating_add(1));
        if let Err(error) = self.ivars().window.navigate(error_page(page, failures.get())) {
            eprintln!("Verba couldn't show its error page: {error}");
        }
    }
}

/// Puts the delegate in front of wry's on the window's `WKWebView`.
pub(crate) fn show_own_page_on_load_failure(window: &WebviewWindow, frontend: Url) -> tauri::Result<()> {
    let target = window.clone();
    // Runs on the main thread, which owns the webview.
    window.with_webview(move |platform| {
        let Some(mtm) = MainThreadMarker::new() else {
            eprintln!("Verba couldn't watch page loads: the webview callback did not run on the main thread");
            return;
        };
        // SAFETY: Tauri hands over the window's live WKWebView (wry's subclass of it), on the main thread.
        let webview: &WKWebView = unsafe { &*platform.inner().cast::<WKWebView>() };
        // SAFETY: property read on the main thread.
        let Some(wry) = (unsafe { webview.navigationDelegate() }) else {
            eprintln!("Verba couldn't watch page loads: the webview has no navigation delegate");
            return;
        };
        let delegate: Retained<LoadFailureDelegate> = {
            let this = mtm
                .alloc::<LoadFailureDelegate>()
                .set_ivars(Ivars { wry, frontend, window: target, failures: Cell::new(0) });
            // SAFETY: NSObject's init on a freshly allocated object.
            unsafe { msg_send![super(this), init] }
        };
        // SAFETY: on the main thread; WebKit reads which callbacks exist here, so this comes after the delegate is whole.
        unsafe { webview.setNavigationDelegate(Some(ProtocolObject::from_ref(&*delegate))) };
        // WKWebView holds its delegate weakly: keep this one for the app's life (one window, never destroyed).
        std::mem::forget(delegate);
    })
}
