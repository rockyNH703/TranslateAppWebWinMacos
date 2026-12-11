//! Updates of the shell itself. The web app updates with every web deploy (shell.rs); the shell only through a signed
//! installer from the update channel (`plugins.updater` in the generated tauri.build.json: `<frontend>/desktop/…`).
//!
//! In the background the shell checks the channel and downloads a newer version. The updater plugin verifies the
//! installer's minisign signature against the public key built into this app, and that the signature names the version
//! the channel announces (`requireSignedVersion`); an older version is never installed (no downgrades). A verified update
//! installs when Verba closes, or at once when the user asks (`shell_update_install`). Any failure leaves the running
//! version as it is and is tried again later. The web app only sees the two commands below, never the plugin.

use serde::Serialize;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// Sent to the web app when an update is downloaded and verified: `{ ready: "<version>" }`.
const EVENT: &str = "shell-update";
const FIRST_CHECK: Duration = Duration::from_secs(5);
const NEXT_CHECK: Duration = Duration::from_hours(6);
const AFTER_FAILURE: Duration = Duration::from_mins(30);
/// For each request (the channel, then the installer): a stalled download must not hold an update forever.
const REQUEST_TIMEOUT: Duration = Duration::from_mins(5);

/// A downloaded, verified update waiting to be installed.
struct Ready {
    update: Update,
    bytes: Vec<u8>,
}

#[derive(Default)]
pub struct Updates(Mutex<Option<Ready>>);

impl Updates {
    fn lock(&self) -> MutexGuard<'_, Option<Ready>> {
        // A poisoned lock only means a panic elsewhere mid-swap; the value is still a whole Option.
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn ready_version(&self) -> Option<String> {
        self.lock().as_ref().map(|ready| ready.update.version.clone())
    }
}

#[derive(Clone, Serialize)]
pub struct UpdateStatus {
    /// The version that installs when Verba closes, if one is downloaded and verified.
    ready: Option<String>,
}

/// Checks the channel and, when it offers a newer version, downloads and verifies it. Ok(None): already up to date.
async fn fetch(app: &AppHandle) -> Result<Option<String>, tauri_plugin_updater::Error> {
    let updates = app.state::<Updates>();
    if let Some(version) = updates.ready_version() {
        return Ok(Some(version));
    }
    let Some(update) = app.updater_builder().timeout(REQUEST_TIMEOUT).build()?.check().await? else {
        return Ok(None);
    };
    // download() refuses bytes whose signature (or signed version) doesn't match: nothing unverified is kept.
    let bytes = update.download(|_, _| {}, || {}).await?;
    let version = update.version.clone();
    *updates.lock() = Some(Ready { update, bytes });
    // Fails only when the webview is gone (the app is closing); the update still installs on exit.
    let _ = app.emit(EVENT, UpdateStatus { ready: Some(version.clone()) });
    Ok(Some(version))
}

/// Checks soon after start, then every few hours; after a failure (offline, channel down, bad signature) sooner.
pub fn start(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(FIRST_CHECK);
        loop {
            let wait = match tauri::async_runtime::block_on(fetch(&app)) {
                Ok(_) => NEXT_CHECK,
                Err(error) => {
                    eprintln!("Verba couldn't check for an update: {error}");
                    AFTER_FAILURE
                }
            };
            thread::sleep(wait);
        }
    });
}

/// On exit: installs a waiting update without reopening Verba (Windows: the installer shows a small progress window;
/// macOS: the app bundle is replaced in place, asking for an administrator only when the user can't write to it).
pub fn install_on_exit(app: &AppHandle) {
    let Some(ready) = app.state::<Updates>().lock().take() else { return };
    if let Err(error) = ready.update.restart_after_install(false).install(&ready.bytes) {
        eprintln!("Verba couldn't install the update: {error}");
    }
}

#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri hands command state by value
pub fn shell_update_status(updates: State<'_, Updates>) -> UpdateStatus {
    UpdateStatus { ready: updates.ready_version() }
}

/// Installs the newest version now and reopens Verba (fetching it first if needed). Windows: the app exits once the
/// installer starts; macOS: the bundle is replaced, then Verba restarts into it. So this returns only on failure (the
/// update stays ready for the next try) or with `false` when there is nothing newer.
#[tauri::command]
pub async fn shell_update_install(app: AppHandle) -> Result<bool, String> {
    let failed = |error: tauri_plugin_updater::Error| format!("update failed: {error}");
    if fetch(&app).await.map_err(failed)?.is_none() {
        return Ok(false);
    }
    let updates = app.state::<Updates>();
    let Some(ready) = updates.lock().take() else { return Ok(false) };
    if let Err(error) = ready.update.install(&ready.bytes) {
        *updates.lock() = Some(ready);
        return Err(failed(error));
    }
    // macOS keeps running the old code after replacing the bundle.
    #[cfg(target_os = "macos")]
    app.request_restart();
    Ok(true)
}
