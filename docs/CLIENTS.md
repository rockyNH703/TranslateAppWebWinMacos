# Verba clients: one hosted web app, thin native shells

Status 2026-12-11: Web live; **Windows shell implemented** (this document's reference implementation); **Android shell
implemented** (`mobile-shell/`, [ANDROID.md](ANDROID.md)); **macOS shell
implemented** (same Tauri shell, [MACOS.md](MACOS.md); not yet built, signed or run: needs a Mac); **iOS shell code
complete** in the Android project (`mobile-shell/ios`, [IOS.md](IOS.md); not compiled yet: needs a Mac). Owner
direction 2026-12-10: the hosted React app is the single source of UI and
features; each platform is a thin, locked-down wrapper around it.

## 1. The model

```
            https://<host>/          (edge: nginx; one origin for UI, /v1/auth, /v1 gateway, /v1/asr/realtime)
                 │
   ┌─────────────┼──────────────────┬──────────────────────┐
 browser     Windows shell       macOS shell            Android shell          iOS shell
             Tauri 2 + WebView2   Tauri 2 + WKWebView    Capacitor 9 + WebView  Capacitor 9 + WKWebView
```

- **UI and features**: the React app in this repo, built and deployed by the gateway deploy kit (`push.sh`). Every client
  loads the same build from `https://<host>/`.
- **Identity and API**: the same account service (`/v1/auth`, Better Auth) and gateway (`/v1`). Because the shell's page
  origin *is* the web origin, every client uses the web's own transport: the HttpOnly session cookie, same-origin
  calls, the same CSP. There is no second auth path to keep in sync.
- **Native shell**: a window, a webview locked to `<host>`, a start page for when the server can't be reached, and a
  native bridge with the few commands only a native app can provide.

## 2. What ships how

| Change | Delivered by | Users do |
|---|---|---|
| Screens, features, copy, design, translations of the UI, sign-in screens, API calls, bug fixes in React code | web deploy (`npm run deploy:translate` in the gateway repo) | nothing: next app start or reload |
| Auth and gateway behaviour | server deploy (same command) | nothing |
| Native bridge commands, IPC permissions, navigation allow-list, start/offline page, the hosted URL, app name, icon, window behaviour, WebView settings, the shell version | a new shell build, published on the update channel (Windows: signed installer + `latest.json`, `push-desktop.sh`; later DMG, store builds) | nothing on Windows 0.3.0+ (installs when the app closes, or **Restart now**) |
| Roll back the UI | `npm run rollback:translate` (previous release; all clients at once) | nothing |
| Roll back a shell | `push-desktop.sh prod --rollback` (previous `latest.json`, for apps not yet updated); apps already updated get a fixed higher version (shells never downgrade) | nothing |

Rule of thumb: if the change is in `src/`, it reaches every platform with a web deploy; if it is in a shell folder
(`src-tauri/`, later `mobile-shell/`), it needs new binaries.

## 3. Security model (what the wrappers must never become)

- **Not an open browser.** Navigation is allowed to exactly `https://<host>` (and the shell's own start page). Any other
  http(s) link opens in the system browser; other schemes are refused; new windows never open in-app.
- **Native bridge scoped to one host.** Only pages from `https://<host>/*` may call native commands, and only the listed
  ones. Windows today: `desktop_auth_listen`, `desktop_auth_cancel` (browser sign-in), `shell_info` (version), `shell_update_status`,
  `shell_update_install` (no arguments: only a newer, signature-checked shell), the native title-bar theme, opening the
  system browser on `https://<host>/*`, the `desktop-auth` and `shell-update` events. No file system, shell, or HTTP plugin. Each new command
  is reviewed as an attack surface for the hosted origin.
- **Session never readable by script.** HttpOnly cookie in the webview's profile (Windows: WebView2 user data, encrypted
  at rest with DPAPI; macOS/iOS: WKWebsiteDataStore; Android: CookieManager storage in the app sandbox).
- **OAuth in the system browser.** Google refuses embedded webviews; desktop uses RFC 8252 loopback + PKCE
  (`/desktop-sign-in`, `POST /v1/auth/desktop/handoff|exchange`, gateway `docs/AUTH.md` §8): the user picks the account
  on Google's page and returns to the app with no code or click (docs/DESKTOP.md has the security note). Android uses
  the same hand-off in a Chrome Auth Tab and returns through a verified App Link (`target: "android"`,
  `/app/android-callback`, `/.well-known/assetlinks.json`; docs/ANDROID.md); iOS in an `ASWebAuthenticationSession`
  whose https callback is `/app/ios-callback` (`target: "ios"`, `/.well-known/apple-app-site-association`; docs/IOS.md).
  No OAuth client secret is in any app.
- **CSP stays the web's.** The edge sends it; the only addition for shells is the Tauri IPC channel (`ipc:`,
  `http://ipc.localhost`) in `connect-src`.
- **Trust boundary = the host.** Whoever controls `<host>` controls the UI in every installed app (as on the web) plus the
  bridge's few commands. That is why the bridge stays tiny and why **a stable domain owned by Verba is required before a
  public release**: today's `*.trycloudflare.com` quick-tunnel name is random, changes when the tunnel restarts
  (installed apps then show "Can't reach Verba" until rebuilt) and sits on a shared Cloudflare domain; Tauri's guidance
  is to grant IPC only to domains whose ownership cannot change.

## 4. Compatibility and failure handling

- `shell_info` → `{version, platform}`. The web app's `MIN_DESKTOP_SHELL_VERSION` (src/platform) names the oldest
  shell it supports; an older shell, or one without `shell_info`, gets a clear "Update Verba for Windows" notice.
- Native calls are feature-detected (a missing command degrades that one feature, never the app).
- Shell commands are **additive**: never rename or remove a command while a supported web release uses it; never ship
  a web release that needs a command before shells with it are out (or gate it on `shell_info.version`).
- Server unreachable at start (tunnel down, offline, maintenance): the bundled start page shows "Can't reach Verba",
  retries with backoff and offers Try again; nothing else is bundled, so there is no stale copy of the UI.

## 5. Offline (future, not built)

The same mechanism serves the browser and every shell: a service worker in the web app (network-first for
`index.html`, cache-first for hashed assets, an offline screen) makes reloads work offline and keeps one source of
truth. Translation itself needs the server; offline features (saved phrases, history) would be stored in the web app's
own storage (IndexedDB) first, and only move behind a native command if the platform storage is needed.

## 6. macOS (Tauri, same shell; implemented, details in [MACOS.md](MACOS.md))

1. Same `src-tauri/` code; nothing in the web app changes: `isDesktop()`, the browser sign-in and "Verba for Mac" copy
   already apply. The start page's origin is `tauri://localhost` (already accepted by the edge and the account
   service); IPC uses `ipc://localhost` (`ipc:` is in the CSP).
2. Mac-only shell parts: Verba's error page on WKWebView (`src-tauri/src/macos_load.rs`), the menu bar
   (`menu.rs`: History/Saved and the other pages emit `menu` events the hosted app routes), close-to-Dock and
   Dock-click reopen, microphone usage text and entitlements, restart after an update.
3. Build, sign (Developer ID), notarize, staple and verify on a Mac with `npm run desktop:build:release`
   (universal `.app`/`.dmg`); update channels `darwin-aarch64` / `darwin-x86_64` (same signed `.app.tar.gz`).
4. Tests: the manual test plan in MACOS.md (WKWebView has no CDP: drive it with `tauri-driver`/WebDriver or the
   app's own Playwright web tests plus manual shell checks).

## 7. Android (built) and iOS (Capacitor shells)

**Android is built** in `mobile-shell/` (Capacitor 9, `server.url = https://<host>`, no bundled UI; details, security
review, build and device test plan in [ANDROID.md](ANDROID.md)). What differs from the first plan: the navigation guard
and the error page are a native `WebViewClient` (Capacitor's `allowNavigation` / `errorPath` can't return to the failed
page or refuse other schemes), and there is one small native plugin (`VerbaShell`) instead of the App / Browser plugins.
**iOS** is the same project's `ios/` platform (shared config, error page and build inputs; Swift guard in front of
Capacitor's web view delegate, the same `VerbaShell` plugin, policy rules in a unit-tested Swift package; build, AASA
and test plan in [IOS.md](IOS.md)); it waits for a Mac, the Team ID and the AASA deployment.

1. **Sign-in with Google**: Google blocks webviews here too. Android: the same hand-off in a Chrome Auth Tab (Custom
   Tab fallback), returning through the verified App Link `https://<host>/app/android-callback` (`/desktop/handoff`
   accepts `target: "android"` since 2026-12-11). iOS: `ASWebAuthenticationSession` with the https callback
   `https://<host>/app/ios-callback` (iOS 17.4+; `target: "ios"`, gateway branch `ios-handoff`), allowed by the
   `webcredentials` entry of the AASA file.
2. **Native bridge**: Android and iOS have `VerbaShell.info` and `VerbaShell.signIn` only; Capacitor's cookie and HTTP
   plugins are disabled and its live-update `WebView` plugin is replaced by an empty one. Session stays the HttpOnly cookie (no secure-storage plugin; the Keystore evaluation is in ANDROID.md).
3. **Store policies to settle first** (owner decisions):
   - Capacitor's docs mark `server.url` as not intended for production; app stores may reject a "website in a wrapper"
     (Apple guideline 4.2 minimum functionality). The usual production pattern is to bundle the web build in the app
     and update it remotely with a live-update channel (self-hosted bundle + signature check, or Capgo/Appflow), which
     keeps "deploy once, every platform updates" for UI changes.
   - Apple requires Sign in with Apple when an iOS app offers Google sign-in (guideline 4.8); the owner declined Apple
     sign-in for now, so this must be revisited before an iOS release (the server already supports Apple, off).
4. **Relationship to the existing mobile app**: `F:\TranslateAppAndroidIOS` is a separate Expo / React Native app with
   its own native UI that talks to the same auth (bearer contract, `docs/AUTH.md` §7) and gateway. Choosing Capacitor
   shells means that app is replaced, not extended; the owner should decide before more mobile UI work is done.

## 8. Checklist for any new shell

- Navigation locked to `<host>`; external links to the system browser; no in-app new windows.
- (Android, iOS) `/.well-known/assetlinks.json` / `apple-app-site-association` on `<host>` for the sign-in return.
- Native bridge granted to `https://<host>/*` only; list every command; no generic file/shell/HTTP access.
- Start page with retry when `<host>` is unreachable; `shell_info` version; minimum version in the web app.
- Google via the system browser + PKCE hand-off; no OAuth secrets in the binary.
- Session = HttpOnly cookie in the webview store; verify nothing auth-related lands in localStorage or files.
- Verify against production: sign up/verify/sign in, Google, two-step + backup code + trust device, devices, change
  password, sign out here / elsewhere (≤ 30 s), delete account, translate / listen / live speech, offline and server-down
  start, an old-shell notice, a web deploy reaching the shell without reinstalling.
