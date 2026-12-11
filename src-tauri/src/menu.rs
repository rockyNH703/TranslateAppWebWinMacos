//! The macOS menu bar. Every custom item emits a `menu` event with its id; the frontend handles it in
//! `src/platform/desktop.ts` (keep `MENU_IDS` there in sync with the ids below).

use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter};

/// View menu: page id, label, accelerator.
const PAGES: [(&str, &str, &str); 5] = [
    ("nav:translate", "Translate", "CmdOrCtrl+1"),
    ("nav:conversation", "Conversation", "CmdOrCtrl+2"),
    ("nav:voice", "Voice", "CmdOrCtrl+3"),
    ("nav:history", "History", "CmdOrCtrl+4"),
    ("nav:saved", "Saved", "CmdOrCtrl+5"),
];

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let settings = MenuItemBuilder::with_id("nav:settings", "Settings…")
        .accelerator("CmdOrCtrl+,")
        .build(app)?;
    let app_menu = SubmenuBuilder::new(app, "Verba")
        .about(None)
        .separator()
        .item(&settings)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let new_translation = MenuItemBuilder::with_id("action:new-translation", "New Translation")
        .accelerator("CmdOrCtrl+N")
        .build(app)?;
    let file_menu = SubmenuBuilder::new(app, "File")
        .item(&new_translation)
        .separator()
        .close_window()
        .build()?;

    let copy_translation = MenuItemBuilder::with_id("action:copy-translation", "Copy Translation")
        .accelerator("CmdOrCtrl+Shift+C")
        .build(app)?;
    let swap_languages = MenuItemBuilder::with_id("action:swap-languages", "Swap Languages")
        .accelerator("CmdOrCtrl+Shift+S")
        .build(app)?;
    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator()
        .item(&copy_translation)
        .item(&swap_languages)
        .build()?;

    let mut view_builder = SubmenuBuilder::new(app, "View");
    for (id, label, accelerator) in PAGES {
        let item = MenuItemBuilder::with_id(id, label).accelerator(accelerator).build(app)?;
        view_builder = view_builder.item(&item);
    }
    let view_menu = view_builder.separator().fullscreen().build()?;

    // Close Window (⌘W) is in File; here the Mac standard: Minimize, Zoom, Bring All to Front.
    let window_menu = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .bring_all_to_front()
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[&app_menu, &file_menu, &edit_menu, &view_menu, &window_menu])
        .build()?;
    app.set_menu(menu)?;
    // macOS lists the open windows in this menu.
    window_menu.set_as_windows_menu_for_nsapp()?;

    app.on_menu_event(|app, event| {
        // The window may be closed to the Dock: a page or action from the menu brings it back first.
        crate::shell::show_main_window(app);
        let _ = app.emit("menu", event.id().0.as_str());
    });
    Ok(())
}
