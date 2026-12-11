# Verba for Android (Capacitor shell)

Since 0.1.0 (2026-12-11) Verba for Android is a **thin Capacitor 9 shell around the hosted Verba web app**
(`mobile-shell/`), built the same way as the Windows shell (docs/DESKTOP.md). It bundles no copy of the UI: it opens
the frontend whose address is baked in at build time. The Expo / React Native app in `TranslateAppAndroidIOS` is a
separate codebase with its own native UI (bearer sessions, gateway docs/AUTH.md §7); the shell does not change it, and
the owner decides which one ships (docs/CLIENTS.md §7).

## What ships how

| Change | Reaches Android users with |
| --- | --- |
| Everything in `src/`: screens, features, copy, styles, auth flows, `/desktop-sign-in`, `/app/android-callback` | **a web deploy** (the app loads the hosted frontend on every start) |
| The shell: Java (`mobile-shell/android/app/src/main/java`), manifest, icon, the error page (copied from `src-tauri/shell`), the frontend address, the version | **a new APK / AAB** through app distribution (Play or a signed APK); there is no self-update of native code |

When the web starts to need something only a newer Android shell has, raise `MIN_ANDROID_SHELL_VERSION`
(`src/platform/shell.ts`): older shells then show "Update Verba for Android. … Install the latest version." and the
Google / Apple buttons say "Update the app to use Google sign-in".

## How the shell works

| Part | Where | Behaviour |
| --- | --- | --- |
| WebView | Capacitor `server.url` = the frontend (`capacitor.config.json`, written by the build script) | The page origin **is** the web origin: same cookies, same CSP, same-origin API calls as the browser. Android System WebView 111+ is needed by the web app (Tailwind 4); older WebViews are not detected by the shell (known limit) |
| Navigation guard | `ShellWebViewClient` + `ShellPolicy.classify` (unit-tested) | The frontend origin (https, exact host, default port, no user info; its own `blob:` URLs) stays in the WebView; any other `http(s)` address opens in the browser (`ACTION_VIEW` + `BROWSABLE`); every other scheme (`intent:`, `javascript:`, `file:`, `content:`, `mailto:`, …) and the shell's own `https://localhost` go nowhere. Frames never open the browser (only the page itself does). `window.open` / `target=_blank` get no new window (`setSupportMultipleWindows(false)`) and go through the same guard. Same rules as the Windows `classify` |
| Error page | `www/` (copy of `src-tauri/shell` + `config.js`), served by `ShellWebViewClient` at `https://localhost/index.html` with a strict CSP (`connect-src <frontend>`), never from the network | When a page **of the app** fails to load (network error, DNS, TLS, HTTP 5xx from the edge or the tunnel), the WebView opens `https://localhost/index.html?retry=<page>&attempt=<n>`: "Verba couldn't load this page", retries after 2, 5, 10, then every 30 s and when the connection comes back, then returns to that page (only an address of the frontend; anything else goes to its start). Links the guard sent to the browser never count. The edge answers `/healthz` with `Access-Control-Allow-Origin: https://localhost` |
| Session | WebView `CookieManager` (app sandbox) | The web's HttpOnly session cookie, exactly as in a browser; never readable by page script. Capacitor's `CapacitorCookies` plugin (which would hand HttpOnly cookies to script) and `CapacitorHttp` are **disabled** (not registered); Capacitor's `/_capacitor_file_`, `/_capacitor_content_` and `/_capacitor_http_interceptor_` routes answer 403. `allowBackup=false` and data-extraction rules exclude everything: no cloud backup and no device transfer of the cookie store. See "Android Keystore" below |
| Native bridge | Capacitor injects its bridge **only into the frontend origin** (`addDocumentStartJavaScript` / `addWebMessageListener` origin rules) | Plugins the page can call: `VerbaShell.info` → `{version, platform:"android"}`; `VerbaShell.signIn {challenge, state, provider?}` (below); Capacitor's built-in `SystemBars` (status bar style and insets: UI only). Capacitor's built-in `WebView` plugin (live-update paths: page script could reload or re-point the shell) is replaced by an empty `NoWebViewPlugin` of the same name. No App, Browser, Filesystem, HTTP or cookie plugin. Service-worker requests are not routed through Capacitor's local server (`resolveServiceWorkerRequests: false`) |
| Permissions | merged manifest | `INTERNET`; `RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS`, asked at runtime only when the page starts live speech (`getUserMedia`); no storage, camera or location permission. `usesCleartextTraffic=false`; release builds are not debuggable and their WebView is not inspectable (`setWebContentsDebuggingEnabled(BuildConfig.DEBUG)`); `setAllowFileAccess/ContentAccess(false)` |
| Back button | `MainActivity` | Back in the web app's history; at its start Android's default (leave the app) |
| Shell version | `VerbaShell.info` | The web compares `version` with `MIN_ANDROID_SHELL_VERSION` (0.1.0) |
| Icon, splash | adaptive vector icon from `app-icon.svg` (minSdk 26: no PNGs), Android 12 splash on the page colour | |

### Google / Apple sign-in in the Android app

Google refuses embedded WebViews, so the app reuses the desktop hand-off (gateway docs/AUTH.md §8, PKCE S256, 60 s
single-use code bound to the user, the approving web session and the challenge) and returns through a **verified App
Link** instead of a loopback port:

1. The page (`src/platform/androidAuth.ts`) makes the PKCE verifier (memory only), challenge and state, shows
   "Continue in your browser… Verba signs you in here when you're done." and calls `VerbaShell.signIn`.
2. The shell (`VerbaShellPlugin`) builds `<frontend>/desktop-sign-in?target=android&challenge&state&provider=google`
   from checked values only and opens it in a **Chrome Auth Tab** (androidx.browser 1.10, Chrome 137+), registered to
   return the https redirect `<frontend>/app/android-callback`. Browsers without Auth Tab get a Custom Tab instead.
3. In the tab, `/desktop-sign-in` goes straight to Google (the user picks the account) and, signed in in that tab for
   that request, calls `POST /v1/auth/desktop/handoff {challenge, state, target:"android"}`, which answers
   `https://<host>/app/android-callback?code&state` (the server's public origin, never a caller-chosen address); the
   page follows it only if it is exactly that path on its own origin.
4. Return to the app, with no code to type and no extra click:
   - Auth Tab: Chrome hands the redirect to the app as the tab's result (it verifies the app against
     `/.well-known/assetlinks.json` first; a failed check returns `RESULT_VERIFICATION_FAILED`, the sign-in fails).
   - Custom Tab: the navigation to `/app/android-callback` is an **App Link** the app claims with `autoVerify`
     (exactly that path; `assetlinks.json` names the package and the release certificate), so Android opens the app.
     If the browser keeps the page anyway (links set to open in the browser, unverified link), the page shows
     **Open Verba**, an `intent:` link for the Verba package only, with the checked code and state.
5. The shell checks the state against the waiting attempt (anything else is ignored) and resolves `{code, state}`;
   the page trades it: `POST /v1/auth/desktop/exchange {code, verifier}`, same origin, so the session arrives as the
   HttpOnly cookie in the WebView.

Why this is safe: the code is useless without the verifier, which never leaves the WebView; the hand-off happens only
after a sign-in made in that browser tab for that request (or a Continue click); the App Link is verified, and even
an app that could intercept it would hold a code it cannot trade. Cancelling (closing the tab) returns the buttons; a
sign-in that comes back after the app was restarted is ignored (the verifier is gone): sign in again.

Email links (confirm, reset) open in the browser or mail app; the app's Check your email screen says to come back and
sign in, as on the desktop.

### Android Keystore: evaluated, not used for the session

The owner asked for Keystore-backed credential storage. Evaluation (2026-12-11):

- The session is an HttpOnly cookie that only the WebView's network stack sends. Moving it into anything page script
  can read (localStorage, a plugin that returns it) would weaken it: refused.
- A native design is possible (the shell reads the cookie through `CookieManager`, keeps it encrypted with a Keystore
  AES key, deletes it from the WebView store on pause and restores it at start), but it adds a second copy to keep in
  step with every server-side change (expiry refresh, sign-out everywhere, password change), a window where the WebView
  has no session, and new failure modes, for little gain: the WebView store is already inside the app sandbox, on
  file-based-encrypted storage (credential-encrypted, unlocked with the user's screen lock), excluded from backup and
  device transfer, and an attacker who can read the sandbox (root) can also use the app's Keystore keys.
- Decision proposed: keep the cookie in the WebView store (as Windows keeps it in the WebView2 profile), with backup
  and transfer off. Revisit only if a threat model needs session theft from a rooted device to be harder.

## Build

Prerequisites: **JDK 21** (Capacitor 9 compiles at Java 21; JDK 17 fails with "invalid source release: 21"), the
Android SDK (platform 37, build-tools) in `ANDROID_HOME`, Node 24, `npm ci` in `mobile-shell/`.

```bash
cd mobile-shell
VERBA_FRONTEND_URL=https://verba.example.com npm run android:build             # signed release APK + AAB in dist/
VERBA_FRONTEND_URL=https://verba.example.com npm run android:build -- --debug  # debug APK (com.verba.translator.debug)
npm test                                                                       # build-script tests (Node)
VERBA_FRONTEND_URL=https://verba.example.com npm run test:android              # ShellPolicy unit tests (Gradle)
```

`scripts/android-build.mjs` requires `VERBA_FRONTEND_URL` (https, lowercase host, no port or path), writes the
git-ignored `www/` and `capacitor.config.json` (`scripts/shell-inputs.mjs`, shared with iOS: docs/IOS.md), runs `cap sync android` and the Gradle wrapper with
`-PverbaFrontendUrl=…` (BuildConfig field and the App Link host in the manifest), and copies
`Verba_<version>_android.apk|.aab` (or `_android-debug.apk`) with `.sha256` files to `mobile-shell/dist/`.
Changing the frontend host needs a new build **and** a matching `assetlinks.json` on that host.

### Release key

- `%USERPROFILE%\.verba\android\verba-release.jks` (PKCS12, RSA 4096, alias `verba`, valid to 2056), its password in
  `verba-release.jks.password.dpapi` (DPAPI, this Windows user only), created 2026-12-11. Or set
  `VERBA_ANDROID_KEYSTORE` and `VERBA_ANDROID_KEYSTORE_PASSWORD`.
- Certificate SHA-256 `B8:EE:E6:40:DD:68:CF:0E:C9:A7:27:32:CE:EA:55:14:46:4F:EB:D3:CD:B5:92:0D:F9:7B:DC:EF:A3:04:27:E7`,
  published in the gateway edge's `/.well-known/assetlinks.json` (`deploy/vm/edge.conf.template`).
- **Back it up** (the `.jks` and its password, offline): apps signed with it can only be updated with it. DPAPI
  protects the password only on this PC for this user: store a copy of the password itself in the owner's password
  manager. With Google Play App Signing this key becomes the upload key, and Play's app-signing certificate SHA-256
  must be added to `assetlinks.json` too.

## Test plan (real device)

Static checks done on the build PC: web unit tests, typecheck, lint; `ShellPolicy` JUnit tests; merged manifest
review; gateway auth tests; edge `validate.sh`. On a phone (adb over Wi-Fi), with the main session's harness
`scratchpad/pv/android-e2e.mjs` (debug build over the WebView's DevTools socket, `adb forward`), then by hand with the
release build:

1. Install: `adb install -r` both APKs; `aapt dump badging` / `apksigner verify --print-certs` (release: not
   debuggable, the release certificate); `adb shell pm get-app-links com.verba.translator` → the host `verified`.
2. Start: opens the hosted app; `VerbaShell.info` = 0.1.0; no update notice.
3. Bridge: `CapacitorCookies`/`CapacitorHttp` calls fail (not registered); `document.cookie`, localStorage and
   sessionStorage hold no session; `fetch("/_capacitor_file_/…")` → 403.
4. Guard: an external link opens the browser (the app stays on the frontend); `intent:` / `mailto:` links do nothing;
   `window.open` opens no window in the app.
5. Error page: offline (DevTools network emulation) → "Verba couldn't load this page" → back online → returns to the
   page; airplane mode at start (by hand) → "You're offline", recovers on its own.
6. Accounts in the WebView: sign up, verification link (opens in the browser; then sign in in the app), sign in,
   two-step (code, backup code, trust device), devices, change password, sign out, sign out everywhere (the app signs
   out ≤ 30 s), delete account; session survives `am force-stop` + restart.
7. Google (release build, by hand): Continue with Google → Auth Tab → pick the account → back in the app signed in,
   with no code or extra tap; cancel (close the tab) → buttons back; Chrome with Auth Tab disabled (Custom Tab path).
8. Live speech: first start asks for the microphone; deny → the web's message; allow → transcript. Back button,
   rotation, dark mode, keyboard over inputs, a web deploy reaching the app without reinstalling.

## Known limits and owner decisions

- Package name `com.verba.translator` (like the desktop identifier) is a placeholder and **permanent once
  published**; the release certificate is permanent too (see Release key).
- The quick-tunnel host changes on tunnel restart: installed apps then show "Can't reach Verba" and their App Link
  host no longer matches. A stable domain is required before distribution (as for Windows).
- Capacitor marks `server.url` as not meant for production and Google Play may judge a "website in a wrapper" thin
  (minimum functionality); the alternative is bundling the web build with a signed live-update channel
  (docs/CLIENTS.md §7). Owner decision before a store release.
- Old Android System WebView (< 111) is not detected: the app would load but the UI may not render.
- Debug builds (`.debug`, debug key) are not in `assetlinks.json`: Google sign-in returns to the app only in release
  builds signed with the release key.
