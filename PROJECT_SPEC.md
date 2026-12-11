# PROJECT_SPEC.md — Verba translation app (one product, five platforms)

**Source of truth for product scope, features, architecture and status.** Design: [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).
Both Claude sessions read both files before starting work and update them in the same commit as the change they
describe. **Web is the master implementation**; Android/iOS and Windows/macOS replicate the finalized web version.
Detail owners (linked, not copied): API wire contract `TranslateAppGateway/contract/api.ts`; infrastructure and
operations `TranslateAppGateway/docs/INFRASTRUCTURE.md` and `docs/SECURITY-OPERATIONS.md`; security findings ledger and
live coordination in `F:\TranslateAppAndroidIOS\.claude-coordination\` (not in git).

## 1. Product
A calm, fast translator: type or speak, get the translation in a single "ink card", listen to it. An account is required
(P2, owner 2026-12-09). No translation content is stored anywhere: not on the device (no history, no saved phrases) and
not on the server.

## 2. Platforms and repositories
| Platform | Tech | Repository | Role |
|---|---|---|---|
| Web | React 19 + TypeScript + Vite + Tailwind 4 + shadcn/ui | `rockyNH703/TranslateAppWebWinMacos` (this repo) | **master** |
| Windows, macOS | Tauri 2 shell that loads the hosted web app (`src-tauri/`, since 0.2.0: UI ships with web deploys, the shell with installers; [docs/DESKTOP.md](docs/DESKTOP.md)) | same repo | replicate web |
| Android (shell) | Capacitor 9 shell that loads the hosted web app (`mobile-shell/`, like the Windows shell: UI ships with web deploys, the shell with APK/AAB builds; [docs/ANDROID.md](docs/ANDROID.md)) | same repo | replicate web |
| iOS (shell) | the same Capacitor 9 project's iOS platform (`mobile-shell/ios`, shared config and error page; the shell ships with TestFlight / App Store builds; [docs/IOS.md](docs/IOS.md)) | same repo | replicate web |
| Android, iOS (Expo) | React Native + Expo, its own native UI on the same auth (bearer) and gateway; a separate codebase, not changed by the shell | `rockyNH703/TranslateAppAndroidIOS` | replicate web |
| Gateway | Node 24 (TypeScript, `ws`, `pg`), Docker | `rockyNH703/TranslateAppGateway` | one backend for all five |

Every client talks only to the gateway; the OllaLink partner key lives only on the gateway (never in any client).

## 3. Architecture and API contract (v1, snake_case; full types in `contract/api.ts`)
| Endpoint | Purpose |
|---|---|
| `/v1/auth/*` (Better Auth, same origin) | accounts: `POST sign-up/email`, `sign-in/email`, `send-verification-email`, `request-password-reset`, `reset-password`, `GET get-session` (no `session.token`), `POST sign-out`, `delete-user`, `change-password` (always signs out every other device, emails a notice), `GET devices`, `POST devices/revoke {id}`, `revoke-other-sessions`, `revoke-sessions`; two-step verification: `sign-in/email` may answer `{twoFactorRedirect:true, twoFactorMethods:["totp"]}` with no session (a 10-minute signed 2FA cookie instead), `POST two-factor/verify-totp {code, trustDevice?}` (without `trustDevice` while signed in: confirms the setup), `two-factor/verify-backup-code {code, trustDevice}` (both answer `{token,user}` and set the session), `two-factor/enable {password?}` → `{totpURI, backupCodes}` (not on until a code is verified), `two-factor/generate-backup-codes {password?}` → `{backupCodes}`, `two-factor/disable {password?}` (security email for enable/disable/new codes), `get-session` user has `twoFactorEnabled`; Google / Apple: `GET providers` → `{google, apple}`, `POST sign-in/social {provider, callbackURL, errorCallbackURL:"/sign-in?error=oauth", newUserCallbackURL}` → `{url, redirect:true}`, `GET list-accounts` → `[{providerId:"credential"\|"google"\|"apple"}]`; desktop and mobile app sign-in through the browser: `POST desktop/handoff {challenge, state, port}` (browser, signed in) → `{redirect:"http://127.0.0.1:<port>/callback?code&state"}`, or `{challenge, state, target:"android"}` → `{redirect:"https://<host>/app/android-callback?code&state"}` (the Android App Link), or `{challenge, state, target:"ios"}` → `{redirect:"https://<host>/app/ios-callback?code&state"}` (the iOS sign-in sheet's https callback; gateway branch `ios-handoff`, not deployed) (400 `INVALID_REQUEST` for anything else, 401), `POST desktop/exchange {code, verifier}` (PKCE S256, from the desktop app) → session cookie (400 `INVALID_CODE`: expired, used, or its web session ended; 403 `INVALID_ORIGIN`), `POST delete-user {}` without a password only within 24 h of signing in (403 `SESSION_EXPIRED`); `list-sessions`/`revoke-session` are disabled (404); session in an HttpOnly cookie; errors `{code,message}` (e.g. 422 `USER_ALREADY_EXISTS`, 403 `EMAIL_NOT_VERIFIED`, 401 `INVALID_EMAIL_OR_PASSWORD`, 400 `INVALID_PASSWORD`, 400 `PASSWORD_TOO_COMMON` / `PASSWORD_CONTAINS_EMAIL` (sign-up, reset, change), 404 `DEVICE_NOT_FOUND`, 401 `INVALID_CODE` / `INVALID_BACKUP_CODE` / `INVALID_TWO_FACTOR_COOKIE`, 429 `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE`, 403 `ACCOUNT_TEMPORARILY_LOCKED`, 429 `TOO_MANY_ATTEMPTS` (5 failed sign-ins per email in 15 min), 429 with Retry-After); passwords 10–128; no captcha and no `client-config` (removed 2026-12-10) |
| `GET /v1/auth/token` | 5-min Ed25519 account JWT for the gateway (cookie in, `{token}` out; 401 = signed out). Clients keep it in memory, single flight, get a new one once on a gateway 401 |
| `POST /v1/session` | removed: 410 `gone` (the old anonymous token) |
| `GET /v1/languages` | supported languages per capability (translate / ASR / TTS); needs the account token |
| `POST /v1/translate` (+ SSE with `Accept: text/event-stream`) | translation; `source` null when auto-detected |
| `GET /v1/tts/voices`, `POST /v1/tts` | voices; MP3/WAV speech, `X-Voice` header |
| `WS /v1/asr/realtime` | live speech: binary PCM16 16 kHz frames → `ready`/`partial`/`final`/`committed`/`error`; auth via subprotocols `verba.v1` + `bearer.<token>` |
| `GET /healthz`, `/readyz` | liveness; readiness (local only) |
| every answer | `X-Request-Id` (CORS-exposed; same ID in edge and gateway logs). Errors add 503 `auth_unavailable` |

Provider (OllaLink) capability today: **translate 13 languages, speech recognition 13, text-to-speech 23**. The pickers
show only what the gateway reports. Limits: text ≤ 5000 chars; errors use `{error:{code,message}}` with codes mapped to
plain user messages; per-IP rate limits and hourly spend budgets (persisted in Postgres).

## 4. Features (web = reference behaviour)
| Feature | Behaviour | Web status |
|---|---|---|
| Text translation | translates 250 ms after typing stops (150 ms after a finished word), Ctrl+Enter now; superseded requests cancelled; swap; auto-detect source; offline shows a clear state and resumes on reconnect; note at the 5,000-character limit; every gateway call times out at 35 s | **done, live in prod** |
| Language picker | popular + all, search; live mode filtered to gateway languages (list cached on the device, refreshed in the background) | done |
| Voice (live speech) | mic → live partial transcript; each confirmed sentence is translated while the user speaks (one request per sentence, max 2 in flight, shown in sentence order whatever order answers arrive, no repeat request for an unchanged sentence); Stop translates only the words still on screen, so the full translation (ordered join) is near-instant; a failed sentence is retried once, then shown with its text and a Retry button (never dropped); requests cancelled on a new session or leaving the screen; a session keeps the languages it started with; mic, worklet and socket start in parallel (audio queued until `ready`); 10 s connect timeout; hidden tab stops and delivers; a dropped session keeps its translated sentences and translates the rest; mic disabled with a reason for languages without ASR | **done, live in prod** (browser-verified) before sentence-level translation; sentence-level translation unit-tested 2026-12-08, not yet checked in a browser or prod |
| Listen (TTS) | gateway voice, system voice fallback; speech rate setting; one clip at a time app-wide (a double click costs one request); playback starts while the audio is still arriving (Media Source Extensions where `audio/mpeg` is supported: Chromium, Safari; whole-clip fallback elsewhere, e.g. Firefox); last 20 clips replay from memory without a request | done (browser-verified in prod) |
| Conversation | two speakers, each a language, turns translated to the other; typed or spoken (live speech in the active speaker's language, one mic at a time); a spoken turn's sentences are translated while the speaker talks, so on Stop the turn is added once (full text) already translated; if the confirmed words changed at the end, the whole turn is translated in one request instead | done in live mode (unit-tested; prod-checked before sentence pre-translation); demo mode keeps the mic disabled |
| Accounts | mandatory: every screen needs a session (signed-out visitors go to Sign in, which returns them to the screen they asked for; session restored on load behind a skeleton). Sign in; create account (name, email, password 10–128 with show/hide) → "Check your email" (resend with a 60 s cooldown) → the emailed link confirms and signs in; forgot password (same answer whether or not the account exists) → reset link → new password (all sessions end). Passwords on a common-password list or containing the email's name part or the account name are refused (sign-up, reset, change). Sign-in for one email locks for 15 minutes after 5 failures (the form shows the wait). Settings → Account security: change password (current + new; every other device is signed out), Your devices (one row per signed-in device: browser and OS from the user agent, "This device", last active; sign out one device, all other devices, or everywhere after a confirm, which signs this tab out like a sign-out with "You were signed out on all devices"). Two-step verification (authenticator app + 10 single-use backup codes): Settings → Account security turns it on (password if the account has one → QR code drawn on the device + key in groups of 4 → confirm a 6-digit code; then the backup codes once with copy / download .txt), makes new backup codes, or turns it off (confirm + password); sign-in then asks for the code on `/two-factor` (or a backup code; "Trust this device for 30 days"). Continue with Google / Apple on Sign in and Create account, shown only for providers the auth service reports (none today until the owner adds credentials; in the desktop and Android apps they run in the browser through `/desktop-sign-in`, and the emailed links open there too, see docs/DESKTOP.md and docs/ANDROID.md); Settings lists the sign-in methods, hides Change password for accounts without one, and deletes such accounts with a confirm only (a session older than 24 h must sign in again). A tab coming back to the front re-checks its session (at most once a minute), so a device signed out elsewhere signs out too. No captcha: abuse protection is server-side (per-IP rate limits on every auth route, mandatory email verification, global hourly cap on account emails); the forms show the 429 "Too many attempts" wait. Sign-out, session expiry and account deletion (password confirm) clear all in-memory content, sign out the other tabs (BroadcastChannel) and replace the history entry so Back shows nothing | **live in production 2026-12-10**, production-verified (see Web status). Account security (change password, devices, lockout and password-policy messages) built 2026-12-10 against the new auth-service contract: unit + e2e in demo mode, not yet verified against the live auth service. Two-step verification and Google / Apple sign-in (web side) built 2026-12-10 against the contract the auth service is adding: unit + e2e in demo mode (demo accepts code 123456), not yet verified against the live auth service |
| History, saved phrases | removed in P2 (no content on the device); data from older versions is wiped at start | removed 2026-12-09 |
| Settings | account (name, email, sign out, delete account), account security (change password, devices), theme, default languages, typing, speech rate, shortcuts | done |
| Copy / share | copy translation | done |
| Sync, offline translation, camera/scan | — | out of scope |

## 5. Key user workflows
0. First visit → Create account → confirm the email link → signed in (later visits: Sign in, or already signed in).
1. Open app → type → translation appears → Listen / Copy. 2. Voice tab → tap mic (permission prompt) → speak →
words appear live → stop → translation. 3. Conversation → set both languages → each person types or speaks →
alternating translated bubbles. 4. Settings → Sign out (all tabs) or Delete account.

## 6. Status (2026-12-08) — update rows, do not append duplicates
| Area | Done | In progress / pending | Blocked on owner |
|---|---|---|---|
| Web | live in production (quick-tunnel URL in `/opt/translateapp/PUBLIC_URL`); CI green; real-time pass 2026-12-08 (prod-verified: no mic/socket leaks, stall/offline recovery, Conversation voice turns, Listen, axe clean on all screens). **P2 accounts live in production 2026-12-10** (release r20261210T061900Z-78bc3c4-ea04839-78bc3c4; no captcha; account email through OllaStack): production verification 145 checks, 144 passed + 1 explained (a 429 the run itself caused while waiting out the sign-up limit); staging 115/115 + 23/23; 186 unit tests; e2e all 5 projects 108 passed, 5 skipped, 2 WebKit timing tests passed on re-run | re-enable the Firefox auth axe scans after a Playwright/axe upgrade; detected-language display (provider sends none) | — |
| Gateway | live; P1 hardening in prod 2026-12-09 (e21662f): account-token (JWT/JWKS) verification ready, per-user + per-address + global budgets (all-or-nothing, refunds, additive across instances), DB role `gw_rw` (no DDL), request IDs, no content caches; 117 tests, staging drill 19/19, contract 61/61, content canary clean in prod | provider busy rate (logged as `provider busy`) | stable hostname (named tunnel), alert destination |
| Windows | 0.3.2 (2026-12-11): thin shell around the hosted web app; signed automatic updates (minisign, signed version, no downgrades; install on close or **Restart now**; channel `/desktop/` + `push-desktop.sh` publish/rollback); Verba's own error page for failed page loads; window kept inside the work area; Google sign-in returns to the app on its own (no confirmation code); clippy (pedantic) clean. **Verified against production 2026-12-11** (release r20261211T052827Z-ab5be41-e36a249-ab5be41): installed-app E2E 40/44 + scaling rerun 6/6 (remaining failures were harness issues, fixed), real updates 0.3.0 → 0.3.1 (Restart now, 38 s) and 0.3.1 → 0.3.2 (on close, 18 s), 6/6 refusals (relabelled build, tampered bytes, downgrade, channel missing), channel rollback; edge 41/41, desktop hand-off 28/28 | owner's real Google sign-in in the app (Google's page can't be automated); 150 % checked via WebView2 device scale 1.5 (RDP session) | Authenticode certificate (OV/EV or Azure Trusted Signing), stable hostname (installer and update channel bake in the host) |
| macOS | code complete 2026-12-11 (branch `macos-shell`, [docs/MACOS.md](docs/MACOS.md)): the Windows shell plus Verba's error page on WKWebView (navigation delegate in front of wry's), Mac menu bar (Verba / File / Edit / View incl. History ⌘4 and Saved ⌘5 / Window), close-to-Dock with Dock-click reopen, microphone only (usage text + `audio-input` entitlement, hardened runtime), restart after **Restart now**; `desktop-build.mjs` builds a universal `.app`/`.dmg`, signs, notarizes, staples, verifies (codesign, stapler, spctl) and writes channels `darwin-aarch64` / `darwin-x86_64`. Checked here: `cargo clippy -D warnings` for both Mac targets (type-check only, no link) and Windows, `cargo test`, web typecheck / lint / unit tests | build, sign, notarize and the manual test plan on a Mac; `push-desktop.sh` needs `TARGET=${TARGET:-windows-x86_64}` (gateway) before Mac updates can be published | a Mac, Apple Developer ID (Developer ID Application certificate, notarization key) |
| Android (shell) | 0.1.0 code complete 2026-12-11 (branch `android-shell`; gateway `android-handoff`): Capacitor 9 shell on the hosted app, navigation guard, Verba's error page, one native plugin (`VerbaShell`: version, browser sign-in), Google through a Chrome Auth Tab back to the app by a verified App Link (no code, no click), release key in `%USERPROFILE%\.verba\android`. Checked here: web unit tests, typecheck, lint; shell policy unit tests; merged release manifest; gateway auth tests and edge `validate.sh` | **APKs not built yet: Capacitor 9 needs JDK 21** (this PC has 17); real-device run (`docs/ANDROID.md` test plan); production deploy of the gateway hand-off + `assetlinks.json` | JDK 21 on the build PC, store listing / distribution, final package name, stable hostname |
| Android | release APK built in WSL (CB2 392c9c6, arm64+x86_64, debug-signed); tsc/lint/jest + CI green; gateway v1 adapter (session, translate, SSE, ASR WS, TTS) | re-sync UI to final web (see DESIGN_SYSTEM divergences); production URL in EAS env | stable hostname, Expo login, store signing, test device |
| iOS (shell) | 0.1.0 code complete 2026-12-11 (branch `ios-shell`; gateway `ios-handoff`): the Android shell's iOS platform in `mobile-shell/` (shared config, error page, inputs), Swift navigation guard in front of Capacitor's delegate (Safari for other sites, no other schemes, no second web view), error page with retry, `VerbaShell` (version, Google in an `ASWebAuthenticationSession` back through the https callback `/app/ios-callback`, iOS 17.4+), Capacitor cookie/HTTP/live-update plugins off, microphone for the app's own page only, ATS strict, inspectable only in Debug; gateway: handoff `target:"ios"`, AASA from deploy.conf `IOS_APP_ID`, `capacitor://localhost` CORS. Checked on Windows: web unit tests, typecheck, lint; mobile-shell tests; Android policy tests; gateway tests, tsc, `validate.sh` | **not compiled** (Swift needs a Mac): `npm run ios:test` / `ios:archive` and the device test plan in docs/IOS.md; gateway deploy with `IOS_APP_ID` | a Mac with Xcode, Apple Developer Team ID, final bundle id, Sign in with Apple (required next to Google), stable hostname |
| iOS (Expo) | code complete in CB2 (same as Android), no build yet | re-sync UI to final web | Apple Developer + Expo (EAS) accounts |

## 7. Decisions (short; details in the coordination DECISIONS.md)
- One gateway for all clients; provider key server-side only; per-user + per-IP limits and budgets. Accounts are
  mandatory (P2, owner 2026-12-09): anonymous sessions are gone; web has no History or Saved phrases.
- No captcha (owner, 2026-12-10): Cloudflare Turnstile is removed from every client and the auth service (no
  `GET /v1/auth/client-config`). Accounts are protected by per-IP rate limits on every auth route (edge + auth
  service), mandatory email verification and a global hourly cap on outgoing account emails. Account emails are sent
  through the owner's OllaStack Agent Mail service (not Resend).
- No translation or speech content is stored or logged anywhere we run (owner, 2026-12-09): no result caches, no history
  on the server, errors logged by name/code only.
- Web-first: web is the master implementation and visual reference (owner, 2026-12-08).
- Production on the shared VM 10.1.50.94 as an isolated `translateapp` compose project; NetSec AI and PadhAI untouched.
- Web build is same-origin (works with the changing quick-tunnel name); desktop/mobile need a stable hostname.
- Desktop = thin shell around the hosted web app (owner, 2026-12-10): UI and features reach Windows with web deploys;
  only shell changes (Rust, native bridge, loader, navigation guard, frontend address) need a new shell release, which
  installed apps (0.3.0+) download, verify (minisign) and install themselves. The session is the web's HttpOnly cookie
  in the WebView2 profile; Google / Apple sign-in runs in the system browser and comes back on its own with PKCE (no
  confirmation code since 2026-12-11, owner).
- One hosted web app, thin native shells for every platform (owner, 2026-12-10): macOS reuses the Tauri shell;
  Android is a Capacitor shell around the same hosted app (`mobile-shell/`, 2026-12-11, [docs/ANDROID.md](docs/ANDROID.md));
  iOS is the same project's iOS platform (`mobile-shell/ios`, 2026-12-11, code complete, [docs/IOS.md](docs/IOS.md)). Store-policy questions and how this relates to the separate Expo app: [docs/CLIENTS.md](docs/CLIENTS.md).
- Glossa-based layout and components (rebuilt from public material, not the paid kit), themed with the OllaConnect
  visual identity (owner, 2026-12-09): Lato, black ink, 2px outlines, hard shadows, red / blue / amber. See DESIGN_SYSTEM.

## 8. Known issues and limitations
- OllaLink returns no detected source language: auto-detected translations show "auto".
- Latency floor is the provider and the tunnel (measured 2026-12-08): translate p50 ~540 ms at the provider (its docs: 0.4–0.9 s
  per short sentence), first speech words ~1.9 s after audio starts, provider confirm of the last words ~2 s; the quick
  tunnel adds ~200 ms per round trip. Since 2026-12-09 an identical repeat is a fresh provider call (~670 ms in prod
  instead of ~4 ms from the old cache) and spends quota: the gateway keeps no content (owner privacy rule).
- The provider answers "busy" to a few % of translate calls; the app retries once after a short pause.
- Production address is a Cloudflare quick tunnel: it changes on tunnel/VM restart (web follows it; desktop/mobile cannot).
- Only 13 languages translatable (provider limit); the 104-language catalogue is filtered in live mode.
- No alert destination configured; health checks log on the VM only.
- Desktop installers not Authenticode-signed (SmartScreen / Gatekeeper warnings) until a code-signing certificate
  exists; updates are signed with the update key regardless.
- Mobile UI predates web-first and diverges in accent values, tabs and extra screens (DESIGN_SYSTEM §9); it still has
  history/phrasebook and anonymous sessions, which P2 removes.
- Demo mode keeps demo accounts in memory (only the signed-in user survives a reload of the tab) and sends no email.
- Privacy policy wording pending with the owner (options in CB2 `docs/owner-review/PRIVACY_POLICY_OPTIONS.md`).
