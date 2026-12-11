fn main() {
    // Declaring the app's own commands makes each one need a permission (allow-<command>), so only the capability that
    // scripts/desktop-build.mjs generates for the hosted frontend can call them; the bundled loader gets none.
    let commands = tauri_build::AppManifest::new().commands(&[
        "desktop_auth_listen",
        "desktop_auth_cancel",
        "shell_info",
        "shell_update_status",
        "shell_update_install",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))
        .expect("failed to run the Tauri build script");
}
