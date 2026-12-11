# Verba for Mac

The Mac app is the same Tauri 2 shell as Windows ([DESKTOP.md](DESKTOP.md)): a window around the hosted Verba web
app, loaded through the bundled loader (`src-tauri/shell/`), with browser sign-in (RFC 8252 loopback + PKCE) and
signed auto-updates. The code is written and checked on Windows; it is built, signed, notarized and tested on a Mac.
Minimum macOS 13 (Tailwind CSS 4 needs Safari 16.4+); universal binary (Apple silicon and Intel).

## What is Mac-specific

| Part | Where | Behaviour on macOS |
| --- | --- | --- |
| Loader origin | `shell.rs` (`is_loader`, `LOADER_PAGE`) | `tauri://localhost` (Windows: `http://tauri.localhost`). The edge's `/healthz` CORS and the account service already accept it; IPC is `ipc://localhost` (`ipc:` is in the edge CSP) |
| Error page | `src-tauri/src/macos_load.rs` | WKWebView has no error page: a failed load leaves the window as it was, a 5xx shows the edge's raw page. A navigation delegate placed in front of wry's (it forwards every other callback to wry unchanged) opens `tauri://localhost/index.html?retry=<page>&attempt=<n>` when a main-frame load **of the web app itself** fails with a network error (`NSURLErrorDomain`, not `-999` cancelled) or answers HTTP 5xx (the response is cancelled first). WebKit's own errors (the navigation guard or the response policy stopping a load) never count. Same `load_failed` / `error_page` rules as WebView2 |
| Menu bar | `src-tauri/src/menu.rs` | Verba (About, Settings… ⌘,, Services, Hide, Quit ⌘Q), File (New Translation ⌘N, Close Window ⌘W), Edit (Undo, Redo, Cut, Copy, Paste, Select All, Copy Translation ⇧⌘C, Swap Languages ⇧⌘S), View (Translate ⌘1, Conversation ⌘2, Voice ⌘3, History ⌘4, Saved ⌘5, Full Screen), Window (Minimize, Zoom, Bring All to Front; the macOS window list). Custom items emit `menu` with their id (`src/platform/desktop.ts` `MENU_IDS`) and bring the window back first |
| Window lifecycle | `lib.rs` | Closing the window (red button, ⌘W) hides it and Verba stays in the Dock; clicking the Dock icon (`RunEvent::Reopen`), launching it again (single instance) or a menu item shows it. Quit (⌘Q) ends the app. In full screen, closing quits (a hidden full-screen window would leave an empty Space). Size, position and maximised state are remembered (`tauri-plugin-window-state`, without the visibility flag so a window hidden at quit still opens) |
| Microphone | `Info.plist`, `Entitlements.plist`, `shell.rs` | `NSMicrophoneUsageDescription`; `com.apple.security.device.audio-input` (needed with the hardened runtime); the webview grants the microphone and denies every other capture request (camera: no usage text, macOS would end the app) |
| Session | WKWebView default data store | Persistent `WKWebsiteDataStore.defaultDataStore` (wry's default, Tauri has no incognito here): the HttpOnly session cookie of the web origin is kept by WebKit per bundle identifier (under `~/Library/WebKit/` and `~/Library/HTTPStorages/`), never readable by script. No Keychain use: there is no token in the shell |
| Updates | `updater.rs` | The update bundle is `Verba.app.tar.gz` (minisign-signed, same key as Windows). It installs when Verba quits (replacing the bundle in place; macOS asks for an administrator only if the user can't write to the app's folder) or at once with **Restart now** (installs, then `request_restart`). The web says "It installs when you quit Verba." on a Mac |
| Entitlements | `Entitlements.plist` | `device.audio-input`, `network.client`. No App Sandbox (Developer ID distribution); under a sandbox the loopback sign-in listener would also need `network.server` |

## Prerequisites on the MacBook

1. Xcode Command Line Tools (`xcode-select --install`), Node 22.12 or later (`package.json` engines), Rust via rustup with
   both targets: `rustup target add aarch64-apple-darwin x86_64-apple-darwin`.
2. Apple Developer Program membership; a **Developer ID Application** certificate in the login keychain
   (`security find-identity -v -p codesigning` shows `Developer ID Application: <Name> (<TEAMID>)`).
3. Notarization credentials, either an App Store Connect API key (`.p8`, Developer access), or a notarytool keychain
   profile made once with your Apple ID and an app-specific password, which then stays in the login Keychain:
   `xcrun notarytool store-credentials verba-notary --apple-id <e-mail> --team-id <TEAMID>` (it prompts for the
   password). `APPLE_ID` / `APPLE_PASSWORD` are refused by the build script: the password would show in the process
   list.
4. The update signing key from the Windows build PC (`%USERPROFILE%\.verba\updater\verba-updater.key`), copied over
   a private channel (not e-mail or chat) to `~/.verba/updater/verba-updater.key`, `chmod 600`, and its password in
   the login Keychain:
   ```bash
   mkdir -p ~/.verba/updater && chmod 700 ~/.verba/updater
   chmod 600 ~/.verba/updater/verba-updater.key
   security add-generic-password -s verba-updater -a "$USER" -w   # prompts for the password
   ```
   It must be the same key as Windows: installed apps only accept updates signed with it (`src-tauri/updater-key.pub`).

## Build, sign, notarize (one command)

```bash
git clone https://github.com/rockyNH703/TranslateAppWebWinMacos.git && cd TranslateAppWebWinMacos   # or git pull
npm ci
export VERBA_FRONTEND_URL=https://<production host>
export APPLE_SIGNING_IDENTITY="Developer ID Application: <Name> (<TEAMID>)"
# Notarization, either:
export APPLE_API_KEY=<key id> APPLE_API_ISSUER=<issuer uuid> APPLE_API_KEY_PATH=~/private_keys/AuthKey_<key id>.p8
# or:  export VERBA_NOTARY_PROFILE=verba-notary
npm run desktop:build:release
```

`scripts/desktop-build.mjs` on macOS:

1. checks the variables before the build (a signed build without notarization fails unless `VERBA_SKIP_NOTARIZATION=1`;
   no `APPLE_SIGNING_IDENTITY` builds an unsigned app with a warning);
2. runs `tauri build --target universal-apple-darwin --bundles app,dmg` (override with your own `--target` /
   `--bundles`, e.g. `-- --target aarch64-apple-darwin`); Tauri signs the app with the hardened runtime and the
   entitlements and writes `Verba.app.tar.gz` + `.sig` (update key from `TAURI_SIGNING_PRIVATE_KEY`/`_PASSWORD`, else
   `~/.verba/updater` + Keychain). With the API key Tauri also notarizes and staples the app. With
   `VERBA_NOTARY_PROFILE` (Tauri has no profile option) the script does it: `ditto` zip, `notarytool submit
   --keychain-profile --wait`, `stapler staple`, then rebuilds `Verba.app.tar.gz` around the stapled app and signs it
   again with `tauri signer sign --app-version <version>`. In that case the app inside the `.dmg` is notarized but not
   stapled (Gatekeeper checks it online on first launch; the `.dmg` itself is stapled);
3. verifies: `codesign --verify --deep --strict`, `xcrun stapler validate` on the app **and** on the app inside the update
   bundle, `spctl --assess --type execute`;
4. signs the `.dmg` if needed, notarizes it (`xcrun notarytool submit --wait`), staples it and checks it with
   `spctl --assess --type open --context context:primary-signature`;
5. writes `release/macos/Verba_<version>_universal.dmg` + `.sha256` and the update channels
   `release/macos/channel/darwin-aarch64/` and `release/macos/channel/darwin-x86_64/` (each `latest.json` and
   `<version>/Verba.app.tar.gz{,.sig}`; the universal bundle serves both).

First notarization can take hours: with the API key add `-- --skip-stapling` for that run, then build again once Apple
has processed it.

### Manual checks (what the script runs, to repeat by hand)

```bash
APP=src-tauri/target/universal-apple-darwin/release/bundle/macos/Verba.app
DMG=release/macos/Verba_<version>_universal.dmg
codesign -dv --verbose=4 "$APP"                       # Authority=Developer ID Application, flags=0x10000(runtime)
codesign -d --entitlements - "$APP"                   # audio-input, network.client
codesign --verify --deep --strict --verbose=2 "$APP"
xcrun stapler validate "$APP" && xcrun stapler validate "$DMG"
spctl --assess --type execute --verbose=4 "$APP"      # accepted, source=Notarized Developer ID
spctl --assess --type open --context context:primary-signature --verbose=4 "$DMG"
lipo -archs "$APP"/Contents/MacOS/*                   # x86_64 arm64
plutil -p "$APP/Contents/Info.plist" | grep -E 'NSMicrophone|LSMinimumSystemVersion|CFBundleShortVersionString'
shasum -a 256 -c "release/macos/Verba_<version>_universal.dmg.sha256"
```

## Publish to the update channel

The edge already serves any `/desktop/<target>/latest.json` (no-cache). The gateway's `deploy/vm/push-desktop.sh`
currently has `TARGET=windows-x86_64` fixed: **before the first Mac release, the gateway owner changes that line to
`TARGET=${TARGET:-windows-x86_64}`** (no other change: it already checks the version, URL, file name, signature and
hash). Then, from the gateway repo on a machine with SSH access to the VM and owner approval for prod:

```bash
TARGET=darwin-aarch64 deploy/vm/push-desktop.sh prod <web repo>/release/macos/channel
TARGET=darwin-x86_64  deploy/vm/push-desktop.sh prod <web repo>/release/macos/channel
curl -s https://<host>/desktop/darwin-aarch64/latest.json   # version and the darwin-aarch64 URL
# rollback: TARGET=darwin-aarch64 deploy/vm/push-desktop.sh prod --rollback   (and darwin-x86_64)
```

The `.dmg` (first install) is distributed separately (e.g. a download link); installed apps update from the channel.

## Checking on Windows (what this branch was verified with)

`cargo check`/`clippy --target aarch64-apple-darwin` (and `x86_64-apple-darwin`) works on Windows except for one C
file: `objc2-exception-helper` compiles `try_catch.m` with a C compiler for the Apple target, which Windows lacks.
`cargo check` never links, so a stand-in compiler that writes empty outputs is enough to type-check every Rust crate:
point `CC_aarch64_apple_darwin` / `AR_aarch64_apple_darwin` (and the `x86_64` pair) at a `.cmd` that runs
`node -e "…write an empty file at the -o argument (or the .a argument)…"`. This checks the Rust code only; linking,
bundling, signing and running need the Mac.

## Manual test plan (on the Mac, signed build)

1. **Install**: open the `.dmg` downloaded with a browser (quarantine on), drag Verba to Applications, open it: no
   Gatekeeper warning beyond "downloaded from the Internet"; "Opening Verba…" then the web app.
2. **Sign-in**: email + password; Google: the browser opens `/desktop-sign-in` ("Verba for Mac"), choose the account,
   Verba comes to the front signed in. Quit and reopen: still signed in (cookie persisted).
3. **Menu**: every item in the table above; ⌘1–⌘5 open the pages, ⌘, Settings, ⌘N New Translation, ⇧⌘C / ⇧⌘S; Edit
   Copy/Paste/Select All in the text box; ⌘Q quits.
4. **Lifecycle**: ⌘W hides the window, the Dock icon brings it back; minimise and click the Dock icon; open Verba again
   from Finder (one instance); move and resize, quit, reopen at the same place; close while hidden then ⌘Q, reopen:
   the window shows. Full screen + ⌘W quits.
5. **Microphone**: Voice → record: macOS asks once with the usage text; deny it in System Settings → Privacy &
   Security → Microphone: the app shows "Allow Verba in System Settings…"; allow it again: recording works.
6. **Links**: an external link (e.g. Privacy) opens in the default browser; `target=_blank` never opens a window.
7. **Error page**: Wi-Fi off, click a page in the app: "Verba couldn't load this page", retries; Wi-Fi on: back to that
   page. Start with Wi-Fi off: "You're offline…". Stop the tunnel/edge (staging): a 5xx shows Verba's page, not the
   edge's. A link the guard sends to the browser never shows the error page.
8. **Update**: install version N, publish N+1 to staging's channel, start: "Verba for Mac N+1 is ready. It installs
   when you quit Verba." **Restart now** reopens on N+1 (About Verba shows it); also quit-to-install. A tampered
   `latest.json` signature or an older version is refused (the app stays on its version).
9. **Intel**: repeat 1, 2, 5 on an Intel Mac or under Rosetta (`arch -x86_64 /Applications/Verba.app/Contents/MacOS/<binary>`).

## Known limits

- **Updates need Verba in /Applications** (or another folder the user can write to). Run from the mounted `.dmg` the
  app is read-only, and run straight from Downloads macOS starts it from a randomised read-only copy (App
  Translocation): installing an update then fails and the app stays on its version. Tell users to drag Verba to
  Applications and open it from there (the `.dmg` window shows the Applications link).

- Verified on Windows only up to `cargo clippy` for both Mac targets (no linking, no run); everything above under
  "Manual test plan" is still to do.
- `push-desktop.sh` needs the one-line `TARGET` change in the gateway repo before Mac updates can be published.
- `productName` / `identifier` (`com.verba.translator`) are still the placeholders noted in DESKTOP.md: fix them
  before the first public Mac release (the identifier names the cookie store and cannot change later without signing
  everyone out).
