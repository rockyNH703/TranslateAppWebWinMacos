//! The desktop app is a thin shell around the hosted Verba web app, whose address is fixed at build time
//! (scripts/desktop-build.mjs writes it to `plugins.verba-shell.frontendUrl`). The window starts on the bundled loader
//! (src-tauri/shell), which opens the web app once it answers. Navigation stays on those two origins: other web
//! addresses open in the system browser; other schemes and new windows never open in the app.

use serde::Serialize;
use tauri::webview::NewWindowResponse;
use tauri::{App, AppHandle, Manager, Url, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

const MAIN_WINDOW: &str = "main";
const CONFIG_KEY: &str = "verba-shell";
/// The bundled loader's start page, where this platform serves it (see `is_loader`).
const LOADER_PAGE: &str = if cfg!(windows) { "http://tauri.localhost/index.html" } else { "tauri://localhost/index.html" };

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Navigation {
    /// Stays in the app window.
    Allow,
    /// Opens in the system browser instead.
    External,
    /// Goes nowhere.
    Deny,
}

/// Where a navigation of the app window may go. `dev`: `tauri dev` serves the loader from a local port.
pub(crate) fn classify(url: &Url, frontend: Option<&Url>, dev: bool) -> Navigation {
    // Url::origin of a blob: URL is the origin inside it, so the web app's own downloads count as its origin.
    let own_frontend = frontend.is_some_and(|frontend| url.origin() == frontend.origin());
    if own_frontend || is_loader(url, dev) {
        return Navigation::Allow;
    }
    match url.scheme() {
        "https" | "http" => Navigation::External,
        _ => Navigation::Deny,
    }
}

/// The bundled loader: `http://tauri.localhost` (Windows) or `tauri://localhost` (macOS).
fn is_loader(url: &Url, dev: bool) -> bool {
    let host = url.host_str();
    match url.scheme() {
        "http" if host == Some("tauri.localhost") => url.port().is_none(),
        "tauri" => host == Some("localhost"),
        "http" => dev && matches!(host, Some("localhost" | "127.0.0.1")),
        _ => false,
    }
}

/// The hosted web app's origin from the build config; https only outside development.
fn frontend_url(app: &App) -> Option<Url> {
    let raw = app.config().plugins.0.get(CONFIG_KEY)?.get("frontendUrl")?.as_str()?;
    let url = Url::parse(raw).ok()?;
    (url.scheme() == "https" || (tauri::is_dev() && url.scheme() == "http")).then_some(url)
}

fn open_in_browser(app: &AppHandle, url: &Url) {
    if let Err(error) = app.opener().open_url(url.as_str(), None::<&str>) {
        // The address itself is not logged: it may carry a token.
        eprintln!("Verba couldn't open a link in the browser: {error}");
    }
}

/// Creates the main window (configured with `create: false`) with the navigation and new-window guards.
pub(crate) fn open_main_window(app: &App) -> Result<(), Box<dyn std::error::Error>> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == MAIN_WINDOW)
        .cloned()
        .ok_or("tauri.conf.json has no main window")?;
    let frontend = frontend_url(app);
    let guarded = frontend.clone();
    let dev = tauri::is_dev();
    let navigating = app.handle().clone();
    let opening = app.handle().clone();
    let builder = WebviewWindowBuilder::from_config(app, &config)?
        .on_navigation(move |url| match classify(url, guarded.as_ref(), dev) {
            Navigation::Allow => true,
            Navigation::External => {
                open_in_browser(&navigating, url);
                false
            }
            Navigation::Deny => false,
        })
        .on_new_window(move |url, _features| {
            // Never a second app window: https links open in the system browser, anything else nowhere.
            if url.scheme() == "https" {
                open_in_browser(&opening, &url);
            }
            NewWindowResponse::Deny
        });
    // macOS: WKWebView would grant every capture request; Verba only records from the microphone (a camera request
    // would even end the app, which has no camera usage text in Info.plist).
    #[cfg(target_os = "macos")]
    let builder = builder.on_permission_request(|_, kind| match kind {
        tauri::webview::PermissionKind::Microphone => tauri::webview::PermissionResponse::Allow,
        _ => tauri::webview::PermissionResponse::Deny,
    });
    let window = builder.build()?;
    if let Err(error) = keep_on_screen(&window) {
        eprintln!("Verba couldn't fit its window to the screen: {error}");
    }
    #[cfg(windows)]
    if let Some(frontend) = frontend {
        show_own_page_on_load_failure(&window, frontend)?;
    }
    #[cfg(target_os = "macos")]
    if let Some(frontend) = frontend {
        crate::macos_load::show_own_page_on_load_failure(&window, frontend)?;
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = (window, frontend);
    Ok(())
}

/// Brings the main window back: launched again (single instance), or the Dock icon clicked on macOS.
pub(crate) fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// A screen rectangle in physical pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Rect {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

/// Where the window must go to lie inside `area` (the screen's work area), or None when it already does. A size from a
/// lower display scaling, or the default 1200 × 800 on a small screen at 150 %, would otherwise put the title bar or
/// the bottom edge out of reach.
pub(crate) fn fit_within(area: Rect, window: Rect) -> Option<Rect> {
    let width = window.width.min(area.width);
    let height = window.height.min(area.height);
    let span = |start: i32, size: u32| i64::from(start) + i64::from(size);
    // Slide the (possibly smaller) window into the area, preferring its current position.
    let place = |at: i32, size: u32, start: i32, room: u32| {
        let latest = span(start, room) - i64::from(size);
        i32::try_from(i64::from(at).clamp(i64::from(start), latest)).unwrap_or(start)
    };
    let fitted = Rect {
        x: place(window.x, width, area.x, area.width),
        y: place(window.y, height, area.y, area.height),
        width,
        height,
    };
    (fitted != window).then_some(fitted)
}

/// Shrinks and moves the window into its screen's work area when it doesn't fit (never when maximised).
fn keep_on_screen(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let Some(monitor) = window.current_monitor()? else { return Ok(()) };
    if window.is_maximized()? || window.is_fullscreen()? {
        return Ok(());
    }
    let area = monitor.work_area();
    let (outer, inner, at) = (window.outer_size()?, window.inner_size()?, window.outer_position()?);
    let current = Rect { x: at.x, y: at.y, width: outer.width, height: outer.height };
    let work = Rect { x: area.position.x, y: area.position.y, width: area.size.width, height: area.size.height };
    let Some(fitted) = fit_within(work, current) else { return Ok(()) };
    // set_size is the inner size: take the frame (title bar, borders) off what fits.
    let (frame_width, frame_height) = (outer.width.saturating_sub(inner.width), outer.height.saturating_sub(inner.height));
    window.set_size(tauri::PhysicalSize::new(fitted.width - frame_width, fitted.height - frame_height))?;
    window.set_position(tauri::PhysicalPosition::new(fitted.x, fitted.y))
}

/// True when a page of the web app did not load: no network, DNS, TLS, the tunnel or the server down (HTTP 5xx).
/// Not for a navigation the app cancelled (the guard above, a newer navigation) nor for the server's own 4xx page.
pub(crate) fn load_failed(success: bool, cancelled: bool, http_status: i32) -> bool {
    http_status >= 500 || (!success && !cancelled && !(400..500).contains(&http_status))
}

/// The bundled loader as Verba's error page: it says what is wrong, keeps retrying, and then returns to `failed`
/// (`retry`); `attempt` (consecutive failures) sets how long it waits before the first retry.
pub(crate) fn error_page(failed: &Url, attempt: u32) -> Url {
    let mut page = Url::parse(LOADER_PAGE).expect("constant URL");
    page.query_pairs_mut().append_pair("retry", failed.as_str()).append_pair("attempt", &attempt.to_string());
    page
}

/// Windows: `WebView2` would show its own error page; the window goes to Verba's instead (see `error_page`; macOS:
/// `macos_load.rs`). Only for
/// a navigation to the web app itself, judged by that navigation's own address: a navigation the guard cancels (another
/// site) also ends "unsuccessful" while the window still shows the web app.
#[cfg(windows)]
fn show_own_page_on_load_failure(window: &tauri::WebviewWindow, frontend: Url) -> tauri::Result<()> {
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::{Arc, Mutex, PoisonError};
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2NavigationCompletedEventArgs2, COREWEBVIEW2_WEB_ERROR_STATUS,
        COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED,
    };
    use webview2_com::{take_pwstr, NavigationCompletedEventHandler, NavigationStartingEventHandler};
    use windows_core::{Interface, BOOL, PWSTR};

    // Navigations to the web app still under way: navigation id -> address.
    let pending: Arc<Mutex<HashMap<u64, Url>>> = Arc::default();
    let started = Arc::clone(&pending);
    let target = window.clone();
    let failures = AtomicU32::new(0);
    // Created on the webview's own thread (COM handlers are not Send).
    window.with_webview(move |platform| {
        let starting = NavigationStartingEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let (mut id, mut uri) = (0u64, PWSTR::null());
            // SAFETY: WebView2 COM calls on live objects handed to this callback, with valid out-pointers.
            unsafe {
                args.NavigationId(&raw mut id)?;
                args.Uri(&raw mut uri)?;
            }
            // A redirect keeps the id: a web-app page redirecting elsewhere is no longer the web app's navigation.
            let mut pending = started.lock().unwrap_or_else(PoisonError::into_inner);
            match Url::parse(&take_pwstr(uri)) {
                Ok(url) if url.origin() == frontend.origin() => pending.insert(id, url),
                _ => pending.remove(&id),
            };
            Ok(())
        }));
        let completed = NavigationCompletedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let (mut id, mut success, mut status) = (0u64, BOOL::default(), COREWEBVIEW2_WEB_ERROR_STATUS::default());
            // SAFETY: as above.
            let http_status = unsafe {
                args.NavigationId(&raw mut id)?;
                args.IsSuccess(&raw mut success)?;
                args.WebErrorStatus(&raw mut status)?;
                args.cast::<ICoreWebView2NavigationCompletedEventArgs2>().map_or(0, |args| {
                    let mut code = 0;
                    args.HttpStatusCode(&raw mut code).map_or(0, |()| code)
                })
            };
            let Some(page) = pending.lock().unwrap_or_else(PoisonError::into_inner).remove(&id) else { return Ok(()) };
            let cancelled = status == COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED;
            if load_failed(success.as_bool(), cancelled, http_status) {
                let attempt = failures.fetch_add(1, Ordering::SeqCst) + 1;
                if let Err(error) = target.navigate(error_page(&page, attempt)) {
                    eprintln!("Verba couldn't show its error page: {error}");
                }
            } else if success.as_bool() {
                failures.store(0, Ordering::SeqCst);
            }
            Ok(())
        }));
        let (mut first, mut second) = (0, 0);
        // SAFETY: registering handlers on the window's own WebView2, on the thread that owns it.
        let added = unsafe {
            platform.controller().CoreWebView2().and_then(|core| {
                core.add_NavigationStarting(&starting, &raw mut first)?;
                core.add_NavigationCompleted(&completed, &raw mut second)
            })
        };
        if let Err(error) = added {
            eprintln!("Verba couldn't watch page loads: {error}");
        }
    })
}

#[derive(Serialize)]
pub struct ShellInfo {
    version: &'static str,
    platform: &'static str,
}

/// The shell's version, so the web app can ask for an update when it needs a newer shell (`MIN_DESKTOP_SHELL_VERSION`).
#[tauri::command]
pub fn shell_info() -> ShellInfo {
    let platform = if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(windows) {
        "windows"
    } else {
        "linux"
    };
    ShellInfo { version: env!("CARGO_PKG_VERSION"), platform }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(value: &str) -> Url {
        Url::parse(value).expect(value)
    }

    fn check(value: &str, dev: bool) -> Navigation {
        classify(&url(value), Some(&url("https://verba.example")), dev)
    }

    #[test]
    fn keeps_the_frontend_and_the_loader_in_the_app() {
        for allowed in [
            "https://verba.example/",
            "https://verba.example/sign-in?next=%2Fvoice",
            "https://verba.example:443/settings",
            "blob:https://verba.example/0b1c-uuid",
            "http://tauri.localhost/index.html",
            "tauri://localhost/index.html",
        ] {
            assert_eq!(check(allowed, false), Navigation::Allow, "{allowed}");
        }
    }

    #[test]
    fn sends_other_web_addresses_to_the_browser() {
        for external in [
            "https://accounts.google.com/o/oauth2/v2/auth",
            "https://verba.example.evil.test/",
            "https://evil.test/?u=https://verba.example",
            "http://verba.example/",
            "https://verba.example:8443/",
            "https://tauri.localhost/",
            "http://tauri.localhost:8080/",
            "http://localhost:1430/",
        ] {
            assert_eq!(check(external, false), Navigation::External, "{external}");
        }
    }

    #[test]
    fn refuses_every_other_scheme() {
        for denied in [
            "file:///C:/Windows/win.ini",
            "data:text/html,<script>alert(1)</script>",
            "javascript:alert(1)",
            "about:blank",
            "ms-settings:privacy",
            "blob:https://evil.test/0b1c-uuid",
            "tauri://other/index.html",
        ] {
            assert_eq!(check(denied, false), Navigation::Deny, "{denied}");
        }
    }

    #[test]
    fn allows_the_local_dev_loader_only_in_development() {
        assert_eq!(check("http://localhost:1430/", true), Navigation::Allow);
        assert_eq!(check("http://127.0.0.1:1430/", true), Navigation::Allow);
        assert_eq!(check("https://localhost:1430/", true), Navigation::External);
    }

    #[test]
    fn without_a_frontend_only_the_loader_stays() {
        assert_eq!(classify(&url("http://tauri.localhost/"), None, false), Navigation::Allow);
        assert_eq!(classify(&url("https://verba.example/"), None, false), Navigation::External);
    }

    const SCREEN_150: Rect = Rect { x: 0, y: 0, width: 1920, height: 1032 }; // 1920 × 1080 minus the taskbar

    #[test]
    fn leaves_a_window_that_fits_alone() {
        assert_eq!(fit_within(SCREEN_150, Rect { x: 100, y: 20, width: 1500, height: 1000 }), None);
        assert_eq!(fit_within(SCREEN_150, SCREEN_150), None);
    }

    #[test]
    fn shrinks_a_window_taller_than_the_screen_and_keeps_its_title_bar_on_screen() {
        // The default 1200 × 800 at 150 %: 1800 × 1200 physical, centred.
        let fitted = fit_within(SCREEN_150, Rect { x: 60, y: -84, width: 1800, height: 1200 });
        assert_eq!(fitted, Some(Rect { x: 60, y: 0, width: 1800, height: 1032 }));
    }

    #[test]
    fn slides_a_window_hanging_off_an_edge_back_in() {
        assert_eq!(fit_within(SCREEN_150, Rect { x: 1500, y: 700, width: 800, height: 600 }), Some(Rect { x: 1120, y: 432, width: 800, height: 600 }));
        assert_eq!(fit_within(SCREEN_150, Rect { x: -300, y: 10, width: 800, height: 600 }), Some(Rect { x: 0, y: 10, width: 800, height: 600 }));
        // A second screen to the left (negative coordinates) is a valid work area too.
        let left = Rect { x: -1280, y: 0, width: 1280, height: 984 };
        assert_eq!(fit_within(left, Rect { x: -1300, y: 0, width: 1500, height: 900 }), Some(Rect { x: -1280, y: 0, width: 1280, height: 900 }));
    }

    #[test]
    fn treats_network_and_server_failures_as_failed_loads() {
        assert!(load_failed(false, false, 0), "no network, DNS, TLS");
        assert!(load_failed(false, false, 502), "edge or tunnel error");
        assert!(load_failed(true, false, 530), "a 5xx page counts even when WebView2 calls it a success");
        assert!(!load_failed(true, false, 200));
        assert!(!load_failed(false, true, 0), "cancelled by the guard or a newer navigation");
        assert!(!load_failed(false, false, 404), "the server's own 4xx page");
    }

    #[test]
    fn error_page_is_the_loader_with_the_address_to_return_to() {
        let page = error_page(&url("https://verba.example/settings?tab=a&b=c"), 3);
        assert_eq!(classify(&page, None, false), Navigation::Allow);
        let query: Vec<(String, String)> = page.query_pairs().into_owned().collect();
        assert_eq!(
            query,
            [("retry".into(), "https://verba.example/settings?tab=a&b=c".into()), ("attempt".into(), "3".into())]
        );
    }

    #[test]
    fn reports_this_shell() {
        let info = shell_info();
        assert_eq!(info.version, env!("CARGO_PKG_VERSION"));
        assert!(["windows", "macos", "linux"].contains(&info.platform));
    }
}
