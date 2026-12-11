# DESIGN_SYSTEM.md — Verba (Glossa-based), shared by all five platforms

**Source of truth for design.** The web app (this repo) is the master implementation; Android/iOS (React Native,
`TranslateAppAndroidIOS`) and Windows/macOS (Tauri + this same React code) reproduce it. Change a design decision here
and in the web code first, then replicate. Product scope, features and status: [PROJECT_SPEC.md](PROJECT_SPEC.md).
Canonical values live in code: [`src/index.css`](src/index.css) (tokens), [`src/components/`](src/components) (components).
If this file and the code disagree, the code wins and this file is corrected in the same commit.

## 1. Reference
**Visual theme: OllaConnect** (https://ollaconnect.com/, inspected in a real browser 2026-12-09; owner decision): white
page, black ink, 2px black outlines with hard 4px offset shadows, red primary actions, blue for links and the active
item, amber highlight shadows, Lato throughout. Layout, components, hierarchy, routes and behaviour are unchanged from
the earlier Glossa-based structure (rebuilt from public material; paid kit not used). OllaConnect has no dark theme:
the dark values are derived from the same identity. Values are **observed** (OllaConnect), **derived** (contrast fixes,
dark theme) or **design choice**.

## 2. Colour tokens (CSS custom properties; Tailwind 4 `@theme inline` maps them to `bg-*`, `text-*`)
| Token | Light | Dark | Use / note |
|---|---|---|---|
| `--background` / `--card` | #ffffff / #ffffff | #0b0b0b / #161616 | page / cards (observed: white page and cards) |
| `--foreground` | #000000 | #fafafa | text (observed: black ink) |
| `--muted` / `--secondary` / `--accent` | #f5f5f5 | #262626 | chips, tiles, hovers |
| `--muted-foreground` | #4d4d4d | #a3a3a3 | secondary text (observed rgba(0,0,0,.7) = #4d4d4d, 8.4:1) |
| `--border` | #e5e5e5 | #2e2e2e | hairline dividers inside cards (observed #e5e5e5) |
| `--outline` | #000000 | #e5e5e5 | 2px outline of cards, bars, inputs (observed 2px black) |
| `--input` | #000000 | #fafafa | input borders |
| `--shadow-hard` | #000000 | #3a3a3a | hard offset shadow colour (observed `4px 4px 0 #000`) |
| `--primary` | #000000 | #fafafa | primary button, selected segment (black) |
| `--brand` | #da291c | #da291c | red: primary/brand buttons, record button, toggles, dots (observed `--red`) |
| `--brand-hover` | #b3211a | #b3211a | red hover (observed `--red-d`) |
| `--brand-strong` | #c5251a | #ff6b5e | red text and eyebrow labels (derived: 5.75:1 on white, 5.3:1 on `--brand-soft`; dark 7:1) |
| `--brand-soft` | #fef2f2 | #3b1210 | selected rows (observed red tint) |
| `--brand-foreground` | #ffffff | #ffffff | text on red |
| `--select` / `--select-foreground` | #1f4fd8 / #ffffff | same | active navigation fill (observed `--blue`, 6.6:1 with white) |
| `--select-text` | #1f4fd8 | #8aa8ff | blue text: links, active tab label, nav hover (dark derived 7.7:1) |
| `--highlight` | #fbbf24 | #fbbf24 | amber: hard shadow under the ink card and marks, active-nav dot (observed `--amber`) |
| `--ring` | #d97706 | #fbbf24 | focus outline 3px, 1px offset (observed amber; light darkened to 3.2:1 for WCAG) |
| `--ink` / `--ink-foreground` | #000000 / #ffffff | #1c1c1c / #fafafa | the translation "ink card" |
| `--ink-muted` / `--ink-raised` | #bfbfbf / #262626 | #b3b3b3 / #303030 | secondary text and raised parts inside the ink card |
| `--destructive` | #da291c | #ff6b5e | destructive actions |
| `--success` | #15803d | #4ade80 | success (observed #15803d) |

Theme: light / dark / system (Settings), applied before first paint by `public/theme-init.js` (no flash).

## 3. Typography (self-hosted via Fontsource `@fontsource/lato`, OFL; works offline)
| Role | Font | Where |
|---|---|---|
| Everything | **Lato** 400 / 700 / 900 (`--font-sans`, `--font-heading`) | UI and body 400; labels, buttons, nav, translations 700; headings and brand 900 |
| Codes and counters | Lato with tabular figures (`--font-mono`) | language codes (900, tracked), character counter, times |

Headings 900 with -0.02em tracking (observed h1 900/-1px, h2 900/-0.6px). Eyebrow labels: 11px, 900, 0.14em tracking,
uppercase, red (observed `.tag`). Translated text: 1.625rem mobile, 1.875rem ≥768px, Lato 700, `leading-snug`;
`lang`/`dir` set per language.

## 4. Shape, spacing, elevation, icons
4px grid (unchanged). Radius base `--radius` 0.75rem: cards 12px (observed), tiles 10–12px, inputs and badges 8px,
buttons 6px (`rounded-control`, observed). Outlines 2px (`border-2 border-outline`). Elevation is a hard offset shadow,
never a blur: `shadow-card` 4px 4px 0 `--shadow-hard`; `shadow-ink` 4px 4px 0 amber (black card); `shadow-mark` 2px
amber (brand mark); `shadow-overlay` 6px (dialogs). **Tactile controls** (`tactile` utility: filled and
outlined buttons, clickable cards, swap and mic buttons): 1.5px outline and a 3px hard shadow; hover lifts 1px (shadow
4px), press pushes 1.5px into the page (shadow 1px); 150ms `cubic-bezier(0.23, 1, 0.32, 1)`; the lift only with a fine
pointer; under reduced motion the shadow still answers, nothing moves. Ghost, link and on-ink buttons stay borderless. Language bar 56px tall with a 40px swap button; icon
buttons 40px (44px targets on touch); toggles 44×26 red. Icons: Lucide, 1.75 stroke; icon tiles are black squares with
a white icon (observed). Sizes and spacing are the same as before the theme change.

## 5. Components (web: `src/components`; shadcn/ui radix-nova base, restyled)
| Component | Spec |
|---|---|
| `Button` | 6px corners, 2px border, Lato 700; variants: `default` (black), `brand` (red, darker red on hover), `outline` (white, black border; inverts to black on hover), `secondary`, `ghost`, `onInk` (inside ink card), `destructive` (red tint, text in `--brand-strong` for contrast), `link` (blue); sizes: `xs`, `sm`, `default`, `lg`, `icon`, `icon-sm`, `icon-lg` |
| `InkCard` | the one translation card per screen: black, amber hard shadow, small red corner bracket + language label, translated text in Lato 700, action row (`onInk` icon buttons: Listen, Copy) |
| `LangTag` | uppercase language code chip, Lato 900 tracked; red when active |
| `LanguageBar` | outlined bar (2px, hard shadow) with source and target language buttons and a black swap square with an amber mark shadow (icon turns 180°) |
| Source card | white card, 2px outline, hard shadow, red eyebrow label, large textarea, `0 / 5,000` counter, mic and clear buttons |
| `Sidebar` / `TabBar` | navigation (see §7); active item = blue fill with white text and an amber dot (Sidebar), blue label and dot (TabBar) |
| `Switch` | 44×26 red toggle (dark grey when off) |
| `ToggleGroup`, `Tooltip`, `Dialog`, `AlertDialog`, `Kbd`, `Skeleton`, `Empty`, `Toaster` (sonner) | shadcn primitives in the house style: selected segment black, dialogs and toasts outlined with hard shadows, empty-state icon in a black tile |
| `ConfirmButton` | two-step destructive confirm |
| `DemoNotice` | banner shown only in mock mode |
| `UpdateNotice` | desktop app only: the offline banner's style (muted tile, 6px corners, 14px text, `role="status"`) with a Lucide download icon; text and an outline `sm` button wrap side by side. A downloaded shell update: bold "Verba for Windows 0.3.1 is ready." + "It installs when you close the app." (Mac: "Verba for Mac 0.3.1 is ready." + "It installs when you quit Verba.", since closing the window keeps the app in the Dock) with **Restart now**. A shell older than `MIN_DESKTOP_SHELL_VERSION`: bold "Update Verba for Windows." + "This version of the app is out of date, so some features may not work." with **Update now** (shells before 0.3.0: no button, "Install the latest version."). While installing the button says "Updating…" (disabled); a failure adds a bold line "Couldn't update. Check your connection and try again.", nothing newer "No newer version is available yet."; above the card on signed-out screens, under the header in the app |
| `AuthLayout` (`src/features/auth`) | signed-out screens: brand mark (and `DemoNotice`) on top, one white card (2px outline, `shadow-card`, 20px padding, 32px from 640px) max 448px wide, centred, with an h1 (Lato 900, 1.75rem), a short muted description and the form; links to the neighbouring screens under the card. No app navigation |
| `Field` / `PasswordField` | bold label above (optional item on the label line, e.g. "Forgot password?"), 44px input with 2px `--input` border and amber focus ring, 16px text; hint and error under it, both in the input's accessible description; error in red with an icon and `aria-invalid` (red border). Password: show/hide toggle (`ghost` icon button, `aria-pressed`) inside the field |
| `FormAlert` / `StatusNote` | form-level problem: 2px red outline, red icon, bold text, `role="alert"`; calm notice (signed out, link sent): muted tile with an info icon, `role="status"` |
| Auth links | blue (`--select-text`), bold, underlined (never colour alone) |
| Account security (`src/features/auth/AccountSecurity.tsx`) | a Settings group of two blocks (20px padding, bold subheading + muted line). **Change password**: `PasswordField`s "Current password" and "New password" (hint "At least 10 characters."), max 448px wide, black `default` submit "Change password" (`aria-disabled` while sending, so focus stays); problems in `FormAlert`, success in `StatusNote` ("Password changed. Other devices were signed out."), fields cleared. **Your devices**: a divided list, one row per device: 40px black icon tile (monitor, or phone for iPhone/iPad/Android), name from the user agent ("Chrome on Windows", "Unknown device"), muted "This device" chip on the current one, muted "Active just now" / "Last active 5 minutes ago" / a date after a week; other rows have an `outline` "Sign out" (name "Sign out <device>"). Loading = two 56px skeleton rows; error = `FormAlert` + outline "Retry"; empty = muted line + "Retry". Under a hairline: outline "Sign out of other devices" (disabled with "No other devices are signed in." when none) and `destructive` `ConfirmButton` "Sign out everywhere" (AlertDialog). After a sign-out action focus moves to the "Your devices" heading and a `StatusNote` says what happened. Buttons here are 44px tall on touch screens |
| Sign-in methods + two-step verification (`src/features/auth/TwoFactorSettings.tsx`) | Account security opens with **Sign-in methods**: muted chips "Password" / "Google" / "Apple"; without a password, Change password is hidden and a muted line says "You sign in with Google. To add a password, use Forgot password on the sign-in screen." **Two-step verification** block (same 20px padding): bold heading + chip "Off" (muted) / "On" (black), muted explainer. Off: black `default` "Turn on" → (account with a password) inline `PasswordField` "Password" (hint "Confirm it's you."), black "Continue" + ghost "Cancel" → QR code (176px, black modules on white in both themes, 2px outline, 6px corners; drawn on the device by `uqr`) beside "Can't scan it?" and the key in bold groups of 4 (`select-all`), then the 6-digit field (numeric, `one-time-code`), muted "Two-step verification isn't on until you enter a code from the app.", black "Turn on" + ghost "Cancel" → **backup codes, shown once**: bold "Save your backup codes", muted why/once text, the 10 codes in a muted 6px panel (bold, tabular; 2 columns from 420px), outline "Copy codes" and "Download .txt" (icons), black "I saved my codes". On: outline "New backup codes" (password, then the codes view with "Your old backup codes no longer work.") and `destructive` "Turn off" (`PasswordConfirmDialog`). After each action a `StatusNote` ends with "We emailed you a confirmation." and focus goes to the heading. Demo mode shows "Demo mode: the code is 123456." |
| `PasswordConfirmDialog` | `destructive` trigger → AlertDialog: title, description, a `PasswordField` when the account has a password (else only the confirm; problems in a `FormAlert`), `destructive` confirm + Cancel, both disabled while running; the error stays in the dialog and focus returns to the field. Used by Delete account and Turn off two-step verification |
| `DeleteAccountButton` | a `PasswordConfirmDialog` ("Delete your account?"); for accounts without a password only a confirm, and a too-old session (403 `SESSION_EXPIRED`) shows "For your security, sign in again, then delete your account." with an outline "Sign out & sign in" |
| Google / Apple buttons (`SocialSignIn`) | only for providers `GET /providers` reports on (none = nothing rendered, no divider); at the top of the Sign in and Create account cards, full width, 48px (`lg`), the house tactile outline and shadow. Google: white in both themes, #1f1f1f text, the four-colour G (inline SVG), "Continue with Google". Apple: black with the white Apple logo (inline SVG), "Continue with Apple"; white with a black logo in dark mode. Then a hairline "or" divider. While the provider page opens both buttons are `aria-disabled` and a screen-reader status says "Opening Google…"; failures in a `FormAlert`. **Desktop, Android and iOS apps**: the sign-in happens in the browser, so the status is visible (`StatusNote`): "Continue in your browser… Verba signs you in here when you're done.", with an outline 48px **Cancel** under it (no code to compare); failures "Sign-in in your browser timed out. Try again." / "…didn't finish. Try again." / "Verba couldn't open your browser. Try again."; a shell too old for it shows the buttons `aria-disabled` as "Update the app to use Google sign-in" |
| Account emails (auth service, gateway repo `auth/src/emailTemplates.ts`) | verification and password reset in the same language as `AuthLayout`: white page, brand mark (`public/email/verba-mark.png`, the BrandMark tile with its amber shadow, 34px) + "Verba" in 900, one white card max 480px with a 2px ink outline, 12px corners and the 4px hard shadow, red uppercase eyebrow, Lato 900 heading (fallback Helvetica/Arial; no web fonts are loaded), muted body, red tactile button (2px ink outline, 3px hard shadow, 6px corners; full width under 520px), the link again as blue bold underlined text, muted footer. Tables + inline styles, light colour scheme, a plain-text part with the same words, nothing loaded from outside Verba's origin. Sender "Verba" |

## 6. Screens and interaction patterns (web routes)
| Route | Screen | Key interactions |
|---|---|---|
| `/sign-in` | Sign in | Google / Apple buttons when offered ("or" divider), then email, password (show/hide, "Forgot password?" on its label line), red Sign in; a status line says why the user is here (signed out, session ended, account deleted, signed out in another tab, signed out on all devices, password changed, expired link, sign-in timed out, "Sign-in with Google didn't finish. Try again." after `?error=oauth`, never the provider's own text); the per-email lockout says "Too many sign-in attempts for this email. Try again in N minutes."; returns to `?next=` (app paths only) |
| `/desktop-sign-in` | Sign in to Verba for Windows (web page the desktop app opens in the system browser) | `AuthLayout` card, signed in or out (signed out: Sign in first, with the status "Sign in to continue to Verba for Windows.", then back here). With `provider=google` (from the app's Google button): "Opening Google…" while it goes straight to Google. Signed in **in this tab for this request**: "Signed in as **email**." and a `StatusNote` "Signing you in to Verba for Windows…" while it hands over by itself. Signed in any other way: "Signed in as **email**.", red **Continue** and outline **Cancel**, both 48px full width; afterwards a `StatusNote` "You're signed in on Verba for Windows. You can close this tab." or "Cancelled. You can close this tab."; problems in a `FormAlert`; a bad link (or 400 from the server) shows "This sign-in link isn't valid" / "Start again from the Verba app." ("Verba for Mac" on a Mac, "Verba for Android" / "Verba for iOS" from the link's `target`, never from the browser) |
| `/app/android-callback` | Return to the Verba app (only when the phone's browser kept the Android app's sign-in link instead of opening the app) | `AuthLayout` card: "Open Verba to finish signing in. This link works for a minute." and a red full-width 48px **Open Verba** link (an intent link to the Verba app only); a malformed link shows "This sign-in link isn't valid" / "Start again from the Verba app." |
| `/app/ios-callback` | Finish in the Verba app (normally never shown: the iOS app's sign-in sheet takes this address before it loads) | `AuthLayout` card, title only plus "If Verba didn't sign you in, start again from the app."; no button (Safari can't hand a same-site link to the app) |
| `/two-factor` | Two-step verification | after a password (or Google / Apple) sign-in of an account with two-step verification: "6-digit code" (numeric, `one-time-code`), checkbox "Trust this device for 30 days", red Verify, link-style "Use a backup code instead" (swaps to a "Backup code" field, focus moves to it; and back); wrong codes, lockout and too-many-attempts in a `FormAlert` (field cleared and focused); a timed-out step (10 min) returns to Sign in with "Sign-in timed out. Enter your email and password again."; footer "Back to sign in"; keeps `?next=` |
| `/sign-up` | Create your account | Google / Apple buttons when offered, then name, email, password (hint "At least 10 characters."), red Create account → `/check-email` |
| `/check-email` | Check your email / Confirm your email | the address in bold, spam hint, outline "Resend link" (disabled with "in N s" for 60 s after each send; available at once when sent here by an unconfirmed sign-in); demo mode adds "Confirm email (demo)" |
| `/forgot-password` | Reset your password | email, red Send reset link; afterwards the same status line for every address ("If an account exists for …") |
| `/reset-password` | Choose a new password / This link has expired | token read once and removed from the address bar; new password (show/hide, hint); success → Sign in with "Your password was changed"; invalid or missing token → "Request a new link" |
| `/` | Translate | type → debounced live translation into the ink card; swap; language picker (filtered to gateway-supported languages in live mode); Listen/Copy; quick tiles (Conversation, Voice); Ctrl+Enter translates now |
| `/voice` | Voice (live speech) | big ink mic button (pulses while listening); live transcript with partial words; the ink card appears with the first confirmed sentence and grows sentence by sentence in order (a pending sentence is a muted "…", a static vermilion-dot "LIVE" badge while listening or translating, no animation); a failed sentence keeps its source text with an inline Retry and a short alert line in the card; Listen/Copy appear once the translation is complete; the translation paragraph is a polite, non-atomic live region (new sentences only); waveform bars; clear error cards (mic denied, no device, busy, connection lost) |
| `/conversation` | Conversation | two speakers ("You"/"They"), each with a language; typed or spoken turns translated into the other language; the composer mic listens in the active speaker's language (live partial line above the input, speaker and languages locked while listening; disabled in demo mode) |
| `/settings` | Settings | Account first (name, email; Sign out; Delete account with password, or a confirm for accounts without one), then Account security (sign-in methods; change password when the account has one; two-step verification; your devices with per-device sign-out, sign out of other devices, sign out everywhere), then theme, default languages, typing, speech rate, Privacy ("Your translations aren't stored"), keyboard shortcuts, about |

History and Saved phrases were removed in P2 (no content on the device). Every app route needs a session; while it is
restored the brand mark and a card skeleton show (never a flash of Sign in); if it can't be checked, a card says so with
"Try again".

States for every screen: loading = skeletons; empty = `Empty` with one clear action; error = card with icon, plain
message per error kind and "Try again"; offline banner (and the ink card says it can't reach the service instead of
spinning); a screen that fails to render shows a reload card inside the shell, never a blank page. Copy is short, plain, sentence case.

## 7. Responsive behaviour (web and desktop)
| Width | Layout |
|---|---|
| ≥1024px | labelled sidebar (Translate, Conversation, Voice; Settings at bottom); Translate: source and ink cards side by side |
| 768–1023px | icon rail with tooltips and shortcut hints |
| <768px | Glossa phone layout: stacked cards, bottom tab bar Translate · raised ink microphone (Voice) · Conversation; Settings is a 44px gear in the top bar |
| auth screens | one centred card at every width (no navigation) |

Content max width 1120px; no horizontal scroll from 320px.

## 8. Motion and accessibility
Motion only where it explains: swap icon 180°, tactile lift and press on buttons and cards (§4), dialog fade, mic pulse
while listening; all off under
`prefers-reduced-motion`. WCAG 2.2 AA colours (§2), visible amber focus rings (3px), skip link, landmarks, labelled controls, 40–44px
targets, live regions for translations and speech status, full keyboard use; axe-core checked in e2e tests.

## 9. Platform adaptations (only where the platform requires it)
| Platform | Adaptation |
|---|---|
| Web | reference implementation; served same-origin with the gateway |
| Windows / macOS (Tauri) | a shell that loads the hosted web app (the same pages, so every web change applies); native menus (macOS: Verba, File, Edit, View with Translate ⌘1 … Saved ⌘5, Window) and keyboard shortcuts; on macOS closing the window keeps Verba in the Dock and the Dock icon brings it back; single instance; window state remembered; links that leave Verba open in the browser. **Loader** (`src-tauri/shell`, shown while the web app is reached): plain HTML/CSS in these tokens, system theme, nothing loaded from outside: the brand mark + "Verba" centred, the muted line "Opening Verba…", and on failure the `AuthLayout`-style card "Can't reach Verba" with the reason ("Verba's service isn't answering right now. Check your connection; Verba keeps trying." or "You're offline. Verba opens as soon as you're back online."), a small status "Trying again in N seconds." and a red tactile **Try again** (48px, full width, amber focus ring) |
| Android / iOS (Capacitor shells, `mobile-shell/`) | the hosted web app itself (every web change applies); the same loader / error page as the desktop (`src-tauri/shell`, served by the app: `https://localhost` on Android, `capacitor://localhost` on iOS); Settings names the platform "Android app" / "iOS app"; system status bar and safe areas from the web's `viewport-fit=cover` insets |
| Android / iOS (React Native) | same tokens, type, components and flows re-implemented in RN; native share/clipboard/haptics; safe areas (details below) |

### Android / iOS details (CB2: Expo SDK 58 / RN 0.88; supplied by the mobile session 2026-12-08)
| Area | Android / iOS |
|---|---|
| Tokens | `src/theme/tokens.ts` mirrors this palette. Light accent #ef4a23 (= `--brand`); filled buttons and accent text use their own darker values for contrast |
| Type | Fraunces (display) + Onest (UI). iOS uses PostScript names per weight (`src/theme/fontStyle.ts`); Android uses family + fontWeight. largeTitle 34/40 |
| Navigation | Expo Router: bottom tabs plus stack screens (voice, conversation, choose-language, settings, phrasebook, onboarding, ...) |
| Touch / a11y | 44pt minimum targets, accessibilityRole/Label on every control, Dynamic Type respected, light/dark follows the system |
| Speech | device STT (on-device when supported) or gateway `WS /v1/asr/realtime`; gateway TTS via expo-audio with a cache |
| Storage | session token in Keychain/Keystore (expo-secure-store); history and settings in expo-sqlite; allowBackup=false |
| Deep links | `+native-intent` strips query/hash; `?listen=1` auto-starts the mic only from in-app taps |

**Known divergences to re-sync to this file once web is final** (mobile UI predates web-first):
- Theme: web now uses the OllaConnect theme (§1-§5: Lato, black outlines, hard shadows, red #da291c / blue #1f4fd8 /
  amber #fbbf24); mobile still has the earlier vermilion Glossa values (`accentStrong` #d63b16 etc.). Web is the reference.
- Tabs: mobile Translate / History / Saved / You vs web Translate / Conversation / Voice (+ Settings); P2 removes
  History and Saved and adds the auth screens (§6).
- Mobile has screens web does not (onboarding, phrasebook, "You", my-languages): decide per feature in PROJECT_SPEC
  before replicating either way.

## 10. Not reproduced from Glossa
Camera, scan, documents, practice, insights, paid plan, notifications; kit placeholder photos. (Sign-in exists since
P2, in the house style above, not Glossa's.)
