//! Native shell for Verba. The whole interface is the shared React app; this crate only adds what a desktop app
//! needs: one instance, remembered window size and position, the native clipboard, and the macOS menu bar.

#[cfg(target_os = "macos")]
mod menu;

#[cfg(desktop)]
use tauri::Manager;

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
        .plugin(tauri_plugin_window_state::Builder::default().build());

    builder
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|_app| {
            // macOS expects an app menu (and an Edit menu for copy and paste in the webview). Windows apps no
            // longer show a menu bar; there the in-app shortcuts cover the same actions.
            #[cfg(target_os = "macos")]
            menu::install(_app.handle())?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Verba");
}
