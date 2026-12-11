# Verba for iOS (Capacitor shell)

Since 0.1.0 (2026-12-11, branch `ios-shell`; gateway `ios-handoff`) Verba for iOS is the **same thin Capacitor 9
shell as Android** (docs/ANDROID.md), in the same `mobile-shell/` project: one `capacitor.config.json`, one error page
(`www/`, copied from `src-tauri/shell`) and one input writer (`scripts/shell-inputs.mjs`) for both platforms. It
bundles no copy of the UI: it opens the frontend whose address is baked in at build time. The Expo app in
`TranslateAppAndroidIOS` is a separate codebase and is not changed (docs/CLIENTS.md §7).

Written and checked on Windows; **nothing iOS has been compiled yet**. Everything that needs a Mac is listed below as
commands.

## What ships how

| Change | Reaches iOS users with |
| --- | --- |
| Everything in `src/` (screens, auth flows, `/desktop-sign-in`, `/app/ios-callback`) | **a web deploy** (the app loads the hosted frontend on every start) |
| The shell: Swift (`mobile-shell/ios/App/App`, `ios/App/VerbaShellPolicy`), Info.plist, entitlements, icon, the error page, the frontend address, the version (`MARKETING_VERSION`) | **a new build** through TestFlight / the App Store |

When the web starts to need something only a newer iOS shell has, raise `MIN_IOS_SHELL_VERSION` (`src/platform/shell.ts`).

## How the shell works

| Part | Where | Behaviour |
| --- | --- | --- |
| Web view | Capacitor `server.url` = the frontend; `VerbaViewController` (a `CAPBridgeViewController`) | The page origin **is** the web origin: same HttpOnly cookie (`WKWebsiteDataStore`, app sandbox), same CSP, same-origin API calls. iOS 17.4+ (`IPHONEOS_DEPLOYMENT_TARGET`, for the https sign-in callback) |
| Navigation guard | `ShellNavigation` (in `VerbaViewController.swift`) + `ShellPolicy.classify` (Swift package, unit-tested) | Sits in front of Capacitor's web view delegate (every method it does not write is forwarded). The frontend origin (https, exact host, default port, no user info, its own `blob:` URLs) stays in the web view; other `http(s)` addresses open in Safari (`UIApplication.open`); every other scheme (`tel:`, `sms:`, `itms-apps:`, `javascript:`, `file:`, `capacitor:`, …) goes nowhere. Frames may only show the app and never open Safari. `target=_blank` / `window.open` never create a second web view (Capacitor's default would open *any* URL with `UIApplication.open`): the app loads in place, other web addresses go to Safari |
| Error page | `www/` → `ios/App/App/public`, served by Capacitor at `capacitor://localhost/index.html`, with a CSP meta tag (`connect-src <frontend>` only) | When a page **of the app** fails (network, DNS, TLS, HTTP 5xx from the edge or tunnel; cancelled loads don't count), the shell opens `capacitor://localhost/index.html?retry=<page>&attempt=<n>` ("Verba couldn't load this page", retries 2/5/10/30 s and when back online), then returns to that page (only an address of the frontend). The hosted page cannot navigate to `capacitor://` itself: the guard allows exactly the one error-page load the shell started. The edge answers `/healthz` with `Access-Control-Allow-Origin: capacitor://localhost` |
| Native bridge | `VerbaShellPlugin.swift`, `NoWebViewPlugin` | `VerbaShell.info` → `{version, platform:"ios"}`; `VerbaShell.signIn {challenge, state, provider?}` (below). Capacitor's `CapacitorCookies` and `CapacitorHttp` are **disabled** (shared config: not registered); its `WebView` live-update plugin (setServerBasePath, persistServerBasePath) is replaced by `NoWebViewPlugin`, which answers `UNIMPLEMENTED`. Built-ins left: Console, SystemBars (status bar, insets) |
| Microphone | `NSMicrophoneUsageDescription`; `ShellNavigation` media-capture decision | Granted only to the frontend's own main frame (`ShellPolicy.allowsMicrophone`); everything else is denied (Capacitor's default grants any origin). iOS asks the user once |
| Transport | Info.plist | App Transport Security strict (`NSAllowsArbitraryLoads` false, `cleartext: false`); `ITSAppUsesNonExemptEncryption` false (standard HTTPS only) |
| Inspector | `VerbaViewController` | `isInspectable` only in DEBUG builds (Capacitor's config sets it false too) |
| Start-up order | `VerbaViewController.capacitorDidLoad` | Checked in the Capacitor 9.1.1 sources (`ios/Capacitor/CAPBridgeViewController.swift`, `loadView`): `prepareWebView` makes the web view and sets Capacitor's `WebViewDelegationHandler` as its navigation and UI delegate, then the bridge is created (plugins registered), then `capacitorDidLoad()` runs, then `viewDidLoad` loads `server.url`; `bridge.config.serverURL` is non-null. So the guard and plugins are in place before the first load. If a later Capacitor breaks that assumption (another delegate, a server.url that is not an https origin), the app does not crash: it logs a fault (subsystem `com.verba.translator`), keeps Capacitor's own navigation rules and registers no `VerbaShell` (the web shows its update notice and no Google sign-in); the debug-only inspector and the `NoWebViewPlugin` replacement still apply |
| Lifecycle, keyboard, status bar | Capacitor | `resume`/`pause` events, the WKWebView keyboard, `SystemBars`; the web handles safe areas (`viewport-fit=cover`, `env(safe-area-inset-*)`) |
| Associated Domains | `App.entitlements`: `applinks:$(VERBA_HOST)`, `webcredentials:$(VERBA_HOST)` | `VERBA_HOST` comes from `ios/App/Verba.local.xcconfig` (written by the build script, git-ignored) through `Verba.xcconfig`; the **Check Verba configuration** build phase fails a build without it or whose `server.url` is another host |

### Google sign-in in the iOS app

Google refuses embedded web views, so the app reuses the Android hand-off (gateway docs/AUTH.md §8, PKCE S256, 60 s
single-use code) with an **https callback** instead of an App Link:

1. The page (`src/platform/androidAuth.ts`, shared by both mobile shells) makes the verifier (memory only), challenge
   and state, shows "Continue in your browser…" and calls `VerbaShell.signIn`.
2. The shell builds `<frontend>/desktop-sign-in?target=ios&challenge&state&provider=google` from checked values only
   and opens it in an `ASWebAuthenticationSession` with `callback: .https(host: <frontend host>, path: "/app/ios-callback")`
   (iOS 17.4+), sharing Safari's cookies (`prefersEphemeralWebBrowserSession = false`: a Verba session already in Safari
   skips the password).
3. In that sheet `/desktop-sign-in` goes straight to Google (the user picks the account), then
   `POST /v1/auth/desktop/handoff {challenge, state, target:"ios"}` → `https://<host>/app/ios-callback?code&state` (the
   server's public origin; the page follows it only if it is exactly that path on its own origin).
4. The session takes that address before it loads and hands it to the app; iOS allows an https callback only for a
   domain associated with this app (`webcredentials` in the AASA file). The shell checks the state and the code's shape
   (`ShellPolicy.callbackCode`) and resolves `{code, state}`; the page trades it with the verifier,
   `POST /v1/auth/desktop/exchange`, same origin, so the session arrives as the HttpOnly cookie.
5. Cancel (closing the sheet) → `cancelled`, the buttons return; a newer attempt replaces an older one.

Universal Link fallback: `applinks` claims `/app/ios-callback` too, so the path is reserved for the app. A page that
nevertheless shows it in Safari (opened by hand) says "Finish in the Verba app"; the app ignores a link that arrives
outside a sign-in (no verifier: nothing to trade). Older iOS (< 17.4) is not supported: the deployment target is 17.4,
the first release with https callbacks (a custom-scheme callback would need a second return path on the server).

Store rule (owner): Apple requires **Sign in with Apple** when an app offers Google sign-in (guideline 4.8). The web
shows Apple only when the auth service reports it; enable Apple on the server before the App Store review.

## Prerequisites (MacBook)

- macOS with **Xcode 16 or newer** (Capacitor 9's package needs Swift tools 6.0) and its command-line tools; Node 24.
- Apple Developer Program membership: the **Team ID** (Membership details, 10 characters) and the bundle id
  `com.verba.translator` registered with the **Associated Domains** capability (Certificates, IDs & Profiles →
  Identifiers). Automatic signing creates the profiles (`-allowProvisioningUpdates`).
- No CocoaPods: Capacitor 9 uses Swift Package Manager (`ios/App/CapApp-SPM`, local package
  `node_modules/@capacitor/ios`). `cap sync ios` makes its links, which Windows cannot (symlinks need admin rights
  there), so the Windows build only copies the inputs.

## Build, test and release (exact commands)

```bash
git clone … && cd TranslateAppWebWinMacos/mobile-shell
npm ci
export VERBA_FRONTEND_URL=https://<host>        # the hosted frontend (https, no port or path)
export VERBA_IOS_TEAM_ID=<TEAMID>               # 10 characters; omit for unsigned simulator builds

npm test                                        # build-script tests (Node)
npm run ios:sync                                # www/, capacitor.config.json, cap sync ios, Verba.local.xcconfig
npm run ios:test                                # swift test (ShellPolicy) + simulator build (unsigned)
npm run ios:archive                             # signed archive + App Store IPA: dist/Verba_<version>_ios.ipa (+ .sha256)
```

The same steps by hand (what the script runs):

```bash
swift test --package-path ios/App/VerbaShellPolicy
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
  -destination 'platform=iOS Simulator,name=iPhone 16' -derivedDataPath ios/App/build build
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' \
  -archivePath ios/App/build/Verba.xcarchive -allowProvisioningUpdates archive
xcodebuild -exportArchive -archivePath ios/App/build/Verba.xcarchive -exportPath ios/App/build/export \
  -exportOptionsPlist ios/App/build/ExportOptions.plist -allowProvisioningUpdates   # method app-store-connect
```

Signing: `DEVELOPMENT_TEAM` comes from `Verba.local.xcconfig` (or pick the team in Xcode → App target → Signing &
Capabilities; automatic signing). Upload to TestFlight: `xcrun altool --upload-app -f dist/Verba_<version>_ios.ipa -t ios
--apiKey <KEY_ID> --apiIssuer <ISSUER_ID>` (App Store Connect API key in `~/.appstoreconnect/private_keys/`), or open the
archive in Xcode → Organizer → Distribute App → App Store Connect, or the Transporter app. Then App Store Connect →
TestFlight → add testers. Raise `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` (App target) for every upload.

Run on a phone: open `ios/App/App.xcodeproj` in Xcode (after `npm run ios:sync`), select the App scheme and the device,
Run. In Debug the web view is inspectable from Safari → Develop.

## AASA deployment (gateway, before the first device test)

1. In the gateway VM's `deploy.conf` (`/etc/translateapp/deploy.conf`): `IOS_APP_ID=<TEAMID>.com.verba.translator`
   (public; `render_edge` refuses a malformed value; without it the file is not served).
2. Deploy the gateway branch `ios-handoff` (handoff `target:"ios"`, the AASA location, the `capacitor://localhost`
   CORS origin): `npm run deploy:translate` in the gateway repo.
3. Check: `curl -sD- https://<host>/.well-known/apple-app-site-association` → `200`, `Content-Type: application/json`,
   no redirect, the app id; Apple's CDN copy: `curl -s https://app-site-association.cdn-apple.com/a/v1/<host>` (it can
   lag up to about a day; during development add `?mode=developer` to both entitlements entries and enable Associated
   Domains Development in the device's Developer settings to fetch directly).
4. The quick-tunnel host changes when the tunnel restarts: every change needs a new build (`VERBA_HOST`) and the AASA
   file on the new host. A stable domain is required before TestFlight beyond the owner.

## Test plan

Checked on Windows (2026-12-11): web unit tests, typecheck, lint; mobile-shell `npm test`; Android `ShellPolicy` tests
(no regression); gateway auth tests, `tsc`, `validate.sh` (AASA render and refusal). Not compiled: all Swift.

On the Mac and a device:
1. `npm run ios:test`: `swift test` (ShellPolicyTests: guard, error page, sign-in address, callback, microphone) and a
   clean simulator build; fix any compiler message first.
2. Start: the hosted app opens; `await Capacitor.nativePromise("VerbaShell","info")` (Safari Web Inspector, Debug) →
   `{version:"0.1.0", platform:"ios"}`; Settings shows "iOS app"; no update notice.
3. Bridge: `Capacitor.nativePromise("WebView","setServerBasePath",{path:"/"})` → `UNIMPLEMENTED`;
   CapacitorCookies / CapacitorHttp not registered; `document.cookie` holds no session.
4. Guard: an external link opens Safari; `tel:` / `mailto:` / `sms:` links do nothing; `window.open("https://example.com")`
   opens Safari, `window.open("/history")` stays in the app; an iframe to another site stays blank.
5. Error page: airplane mode at start → "You're offline", recovers on its own; offline while navigating → "Verba
   couldn't load this page", back online → the same page; stopping the gateway → 5xx → error page.
6. Accounts in the web view: sign up, verification link (opens in Safari; then sign in in the app), sign in, two-step,
   devices, change password, sign out everywhere (the app signs out ≤ 30 s), delete account; the session survives a
   force quit.
7. Google (signed build, AASA deployed): Continue with Google → sign-in sheet → pick the account → back in the app
   signed in, no code or tap; cancel the sheet → buttons back; a second attempt while one is open replaces it.
8. Live speech: the first start asks for the microphone; deny → the web's message; allow → transcript. Rotation,
   dark mode, keyboard over inputs, safe areas (notch, home indicator), iPad split view, a web deploy reaching the app
   without reinstalling.

## Known limits and owner decisions

- **Team ID** (`VERBA_IOS_TEAM_ID`, deploy.conf `IOS_APP_ID`) is a placeholder until the owner supplies it; the
  **bundle id** `com.verba.translator` matches Android's package and is permanent once on the App Store.
- Capacitor marks `server.url` as not meant for production, and App Review may judge a web wrapper thin (guideline
  4.2); Sign in with Apple is required next to Google (4.8). Owner decisions before the App Store (docs/CLIENTS.md §7).
- Capacitor serves `capacitor://localhost/_capacitor_file_/…` (any readable file) to pages of that origin; only the
  bundled error page runs there (the guard never navigates the hosted page to it) and the web CSP (`default-src 'self'`)
  keeps the hosted page from loading it.
- `ios/App/CapApp-SPM/Package.swift` is regenerated by `cap sync ios` on the Mac (links instead of the relative path
  written on Windows): commit that change after the first Mac sync.
