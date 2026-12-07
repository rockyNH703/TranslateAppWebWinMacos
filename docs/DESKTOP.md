# Desktop builds (Windows and macOS)

The desktop apps are the same React app inside a Tauri 2 shell (`src-tauri/`). Status: **code complete, not
built yet** (owner decision: web first; Windows and macOS builds will be run later).

## What the desktop shell adds

| Feature | Where |
| --- | --- |
| Single instance: launching again focuses the open window | `src-tauri/src/lib.rs` (tauri-plugin-single-instance) |
| Window size, position and maximised state remembered | `src-tauri/src/lib.rs` (tauri-plugin-window-state) |
| Native clipboard for Copy | `src/platform/clipboard.ts` + tauri-plugin-clipboard-manager |
| Native title bar follows the app theme | `src/platform/desktop.ts` (`setTheme`) |
| macOS menu bar: app menu, File, Edit (copy and paste), View with ⌘1–⌘5, Window | `src-tauri/src/menu.rs`, events handled in `src/features/shortcuts/useGlobalShortcuts.ts` |
| Windows: no menu bar (current Windows convention); Ctrl+1–5, Ctrl+, and the other shortcuts work in-app | `src/features/shortcuts/shortcuts.ts` |
| Microphone: Windows WebView2 asks the user; macOS shows the `NSMicrophoneUsageDescription` text | `src-tauri/Info.plist`, `src-tauri/Entitlements.plist` |
| Strict CSP, least-privilege permissions | `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json` |

## Windows

Prerequisites (already present on the development PC): Microsoft C++ Build Tools, WebView2 (built into
Windows 10/11), Rust (installed at `F:\dev\rust`; new terminals have it on PATH).

```bash
npm install
npm run desktop:dev       # development window with hot reload
npm run desktop:build     # installer
```

Output: `src-tauri/target/release/bundle/nsis/Verba_0.1.0_x64-setup.exe` (per-user install, no admin rights;
includes the WebView2 bootstrapper). The first build downloads NSIS helper tools (needs internet) and compiles
the Rust dependencies (several minutes, about 2–3 GB in `src-tauri/target`).

## macOS (over SSH or on the Mac)

```bash
xcode-select --install                                  # Xcode command-line tools
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # Rust (or install rustup from rustup.rs)
git clone https://github.com/rockyNH703/TranslateAppWebWinMacos.git && cd TranslateAppWebWinMacos
npm ci
npm run desktop:build -- --bundles app,dmg
```

Universal build (Apple Silicon and Intel in one app):

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run desktop:build -- --target universal-apple-darwin --bundles app,dmg
```

Output: `src-tauri/target/release/bundle/macos/Verba.app` and `bundle/dmg/Verba_0.1.0_*.dmg`. The minimum
macOS version is 13 (Ventura), because Tailwind CSS 4 needs Safari 16.4 or newer in the webview.

### Signing and notarization

Unsigned builds run locally but Gatekeeper blocks them on other Macs. For distribution set
`APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` and
`APPLE_TEAM_ID` before `tauri build` (see https://v2.tauri.app/distribute/sign/macos/). Windows code signing is
optional but avoids SmartScreen warnings (https://v2.tauri.app/distribute/sign/windows/).

## Identity to review before release

`productName` "Verba" and `identifier` "com.verba.translator" in `src-tauri/tauri.conf.json` are placeholders.
Change both before the first public release (the identifier cannot change later without breaking updates and
saved data).
