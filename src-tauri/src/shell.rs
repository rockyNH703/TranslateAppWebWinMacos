//! The desktop app is a thin shell around the hosted Verba web app, whose address is fixed at build time
//! (scripts/desktop-build.mjs writes it to `plugins.verba-shell.frontendUrl`). The window starts on the bundled loader
//! (src-tauri/shell), which opens the web app once it answers. Navigation stays on those two origins: other web
//! addresses open in the system browser; other schemes and new windows never open in the app.

use serde::Serialize;
use tauri::webview::NewWindowResponse;
use tauri::{App, AppHandle, Url, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

const MAIN_WINDOW: &str = "main";
const CONFIG_KEY: &str = "verba-shell";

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
    let dev = tauri::is_dev();
    let navigating = app.handle().clone();
    let opening = app.handle().clone();
    WebviewWindowBuilder::from_config(app, &config)?
        .on_navigation(move |url| match classify(url, frontend.as_ref(), dev) {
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
        })
        .build()?;
    Ok(())
}

#[derive(Serialize)]
pub struct ShellInfo {
    version: &'static str,
    platform: &'static str,
}

/// The shell's version, so the web app can ask for an update when it needs a newer shell (MIN_DESKTOP_SHELL_VERSION).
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

    #[test]
    fn reports_this_shell() {
        let info = shell_info();
        assert_eq!(info.version, env!("CARGO_PKG_VERSION"));
        assert!(["windows", "macos", "linux"].contains(&info.platform));
    }
}
