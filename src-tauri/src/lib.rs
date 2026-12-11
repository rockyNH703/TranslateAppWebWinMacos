//! Native shell for Verba: a window around the hosted Verba web app (`shell.rs`), plus what the web app can't do by
//! itself: sign-in through the system browser (`desktop_auth.rs`), signed updates of the shell (`updater.rs`), one
//! instance, remembered window size and position, and the macOS menu bar.

#[cfg(desktop)]
mod desktop_auth;
#[cfg(target_os = "macos")]
mod menu;
#[cfg(desktop)]
mod shell;
#[cfg(desktop)]
mod updater;

#[cfg(desktop)]
use tauri::Manager;

/// Starts Verba.
///
/// # Panics
/// When Tauri can't start at all (no window system, a broken build config): there is nothing to fall back to.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    #[cfg(desktop)]
    let builder = builder
        // Registered first: launching Verba again focuses the open window instead of starting a second copy.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        // Saves and restores the window's size, position and maximised state between launches.
        .plugin(tauri_plugin_window_state::Builder::default().build())
        // Opens the browser sign-in page and every link that leaves the web app.
        .plugin(tauri_plugin_opener::init())
        // Shell updates; the web app reaches them only through updater.rs's two commands.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(desktop_auth::Listener::default())
        .manage(updater::Updates::default())
        // Callable only by the hosted frontend (the capability scripts/desktop-build.mjs generates); see build.rs.
        .invoke_handler(tauri::generate_handler![
            desktop_auth::desktop_auth_listen,
            desktop_auth::desktop_auth_cancel,
            shell::shell_info,
            updater::shell_update_status,
            updater::shell_update_install
        ]);

    builder
        .setup(|app| {
            #[cfg(desktop)]
            {
                shell::open_main_window(app)?;
                updater::start(app.handle());
            }
            // macOS expects an app menu (and an Edit menu for copy and paste in the webview). Windows apps no
            // longer show a menu bar; there the in-app shortcuts cover the same actions.
            #[cfg(target_os = "macos")]
            menu::install(app.handle())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Verba")
        .run(|app, event| {
            // A verified update waiting to install goes in as Verba closes.
            #[cfg(desktop)]
            if let tauri::RunEvent::Exit = event {
                updater::install_on_exit(app);
            }
            #[cfg(not(desktop))]
            let _ = (app, event);
        });
}
