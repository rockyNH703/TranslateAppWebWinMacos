//! Native shell for Verba: a window around the hosted Verba web app (`shell.rs`), plus what the web app can't do by
//! itself: sign-in through the system browser (`desktop_auth.rs`), signed updates of the shell (`updater.rs`), one
//! instance, remembered window size and position, and on macOS the menu bar, the error page (`macos_load.rs`) and the
//! Mac window lifecycle (closing the window keeps Verba in the Dock; the Dock icon brings it back).

#[cfg(desktop)]
mod desktop_auth;
#[cfg(target_os = "macos")]
mod macos_load;
#[cfg(target_os = "macos")]
mod menu;
#[cfg(desktop)]
mod shell;
#[cfg(desktop)]
mod updater;

/// The window-state plugin. macOS leaves out whether the window was visible: it may be hidden (closed to the Dock)
/// when Verba quits, and must still open next time.
#[cfg(desktop)]
fn window_state<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    use tauri_plugin_window_state::{Builder, StateFlags};
    let flags = if cfg!(target_os = "macos") { StateFlags::all() - StateFlags::VISIBLE } else { StateFlags::all() };
    Builder::default().with_state_flags(flags).build()
}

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
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| shell::show_main_window(app)))
        // Saves and restores the window's size, position and maximised state between launches.
        .plugin(window_state())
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

    // macOS: closing the window hides it and Verba stays in the Dock (Quit, ⌘Q, ends it), like other Mac apps. Not in
    // full screen, where a hidden window would leave an empty Space behind: there closing quits.
    #[cfg(target_os = "macos")]
    let builder = builder.on_window_event(|window, event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            if !window.is_fullscreen().unwrap_or(false) {
                api.prevent_close();
                let _ = window.hide();
            }
        }
    });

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
            #[cfg(desktop)]
            match event {
                // A verified update waiting to install goes in as Verba closes.
                tauri::RunEvent::Exit => updater::install_on_exit(app),
                // macOS: the Dock icon clicked (or the app opened again) while its window is hidden or minimised.
                #[cfg(target_os = "macos")]
                tauri::RunEvent::Reopen { .. } => shell::show_main_window(app),
                _ => {}
            }
            #[cfg(not(desktop))]
            let _ = (app, event);
        });
}
