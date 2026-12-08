# DESIGN_SYSTEM.md — Verba (Glossa-based), shared by all five platforms

**Source of truth for design.** The web app (this repo) is the master implementation; Android/iOS (React Native,
`TranslateAppAndroidIOS`) and Windows/macOS (Tauri + this same React code) reproduce it. Change a design decision here
and in the web code first, then replicate. Product scope, features and status: [PROJECT_SPEC.md](PROJECT_SPEC.md).
Canonical values live in code: [`src/index.css`](src/index.css) (tokens), [`src/components/`](src/components) (components).
If this file and the code disagree, the code wins and this file is corrected in the same commit.

## 1. Reference
**Glossa – Translation App UI Kit** by DraftScreens (https://draftscreens.com/templates/glossa/figma). Rebuilt from the
public page and 25 public 390×844 previews only (paid files not used; previews not committed): Glossa-based, not a pixel
copy. Values are **observed** (public Glossa), **derived** (contrast fixes) or **design choice** (desktop, dark theme).

## 2. Colour tokens (CSS custom properties; Tailwind 4 `@theme inline` maps them to `bg-*`, `text-*`)
| Token | Light | Dark | Use / note |
|---|---|---|---|
| `--background` | #fbfbfa | #111214 | page |
| `--foreground` | #15171a | #f3f1ec | text (dark 16.6:1) |
| `--card` | #ffffff | #1a1c1f | cards |
| `--muted` / `--secondary` / `--accent` | #f1f1ee | #24272b | chips, tiles, hovers |
| `--muted-foreground` | #6b6e75 | #9a9da4 | secondary text (derived: Glossa #80838a fails AA; #6b6e75 = 4.93:1) |
| `--border` | #ebebe7 | #2a2d32 | hairlines |
| `--input` | #e2e2dc | #34373d | input borders |
| `--primary` | #15171a | #f3f1ec | primary button (ink) |
| `--brand` | #ef4a23 | #ef4a23 | vermilion: marks, dots, toggles, focus ring (non-text) |
| `--brand-strong` | #c4381a | #ff6b47 | vermilion text and brand buttons (derived 5.16:1) |
| `--brand-soft` | #fde8e1 | #3a1d15 | selected rows |
| `--brand-foreground` | #ffffff | #15171a | text on brand buttons |
| `--ink` / `--ink-foreground` | #15171a / #f7f4ee | #22252a / #f3f1ec | the translation "ink card" |
| `--ink-muted` / `--ink-raised` | #a3a6ad / #23262b | #a3a6ad / #2d3036 | secondary text and raised parts inside the ink card |
| `--destructive` | #c4381a | #ff6b47 | destructive actions |
| `--success` | #17805a | #3cc68f | success (derived: Glossa #1f9d6b fails on white) |
| `--ring` | #ef4a23 | #ef4a23 | focus ring |

Theme: light / dark / system (Settings), applied before first paint by `public/theme-init.js` (no flash).

## 3. Typography (self-hosted via Fontsource, OFL; works offline)
| Role | Font | Where |
|---|---|---|
| UI and source text | **Onest** Variable (`--font-sans`) | everything by default |
| Headings and translated text | **Fraunces** Variable (`--font-heading`) | page titles, ink card translation (large, warm white) |
| Language codes | **Geist Mono** Variable (`--font-mono`) | small uppercase chips: EN, ES, PT |

Translated text: 1.625rem mobile, 1.875rem ≥768px, `leading-snug`, `text-balance`; `lang`/`dir` set per language.

## 4. Shape, spacing, elevation, icons
4px grid. Radius base `--radius` 1rem: cards 22px, tiles and inputs 16px, chips/buttons/language bar pills (full).
Language bar 56px tall with a 40px ink swap circle; icon buttons 40px circle (44px targets on touch); toggles 44×26
vermilion. Soft card shadow from `--shadow-color`. Icons: Lucide, 1.75 stroke.

## 5. Components (web: `src/components`; shadcn/ui radix-nova base, restyled)
| Component | Spec |
|---|---|
| `Button` | variants: `default` (ink), `brand` (vermilion strong), `outline`, `secondary`, `ghost`, `onInk` (inside ink card), `destructive`, `link`; sizes: `xs`, `sm`, `default`, `lg`, `icon`, `icon-sm`, `icon-lg` |
| `InkCard` | the one translation card per screen: ink background, small vermilion corner bracket + language label, translated text in Fraunces, action row (`onInk` icon buttons: Listen, Copy, Save) |
| `LangTag` | mono uppercase chip with the language code |
| `LanguageBar` | pill with source and target language buttons and the ink swap circle (icon turns 180°) |
| Source card | white card, uppercase label, large textarea, `0 / 5,000` counter (a short vermilion note at the limit), mic and clear buttons |
| `Sidebar` / `TabBar` | navigation (see §7); active item = white pill with vermilion dot |
| `Switch` | 44×26 vermilion toggle |
| `ToggleGroup`, `Tooltip`, `Dialog`, `AlertDialog`, `Kbd`, `Skeleton`, `Empty`, `Toaster` (sonner) | shadcn primitives in the house style |
| `ConfirmButton` | two-step destructive confirm |
| `DemoNotice` | banner shown only in mock mode |

## 6. Screens and interaction patterns (web routes)
| Route | Screen | Key interactions |
|---|---|---|
| `/` | Translate | type → debounced live translation into the ink card; swap; language picker (filtered to gateway-supported languages in live mode); Listen/Copy/Save; quick tiles (Conversation, Voice, History); Recent list; Ctrl+Enter translates now |
| `/voice` | Voice (live speech) | big ink mic button (pulses while listening); live transcript with partial words; the ink card appears with the first confirmed sentence and grows sentence by sentence in order (a pending sentence is a muted "…", a static vermilion-dot "LIVE" badge while listening or translating, no animation); a failed sentence keeps its source text with an inline Retry and a short alert line in the card; Listen/Copy appear once the translation is complete; the translation paragraph is a polite, non-atomic live region (new sentences only); waveform bars; clear error cards (mic denied, no device, busy, connection lost) |
| `/conversation` | Conversation | two speakers ("You"/"They"), each with a language; typed or spoken turns translated into the other language; the composer mic listens in the active speaker's language (live partial line above the input, speaker and languages locked while listening; disabled in demo mode) |
| `/history` | History | grouped by day, kind icons (text/voice/conversation), clear all (confirm), max 300 |
| `/saved` | Saved phrases | starred translations, Listen/Copy/remove, max 500 |
| `/settings` | Settings | theme, speech rate, save history toggle, keyboard shortcuts list |

States for every screen: loading = skeletons; empty = `Empty` with one clear action; error = card with icon, plain
message per error kind and "Try again"; offline banner (and the ink card says it can't reach the service instead of
spinning); a screen that fails to render shows a reload card inside the shell, never a blank page. Copy is short, plain, sentence case.

## 7. Responsive behaviour (web and desktop)
| Width | Layout |
|---|---|
| ≥1024px | labelled sidebar (Translate, Conversation, Voice, History, Saved; Settings at bottom); Translate: source and ink cards side by side |
| 768–1023px | icon rail with tooltips and shortcut hints |
| <768px | Glossa phone layout: stacked cards, bottom tab bar with the raised ink microphone |

Content max width 1120px; no horizontal scroll from 320px.

## 8. Motion and accessibility
Motion only where it explains: swap icon 180°, slight button press, dialog fade, mic pulse while listening; all off under
`prefers-reduced-motion`. WCAG 2.2 AA colours (§2), visible focus rings, skip link, landmarks, labelled controls, 40–44px
targets, live regions for translations and speech status, full keyboard use; axe-core checked in e2e tests.

## 9. Platform adaptations (only where the platform requires it)
| Platform | Adaptation |
|---|---|
| Web | reference implementation; served same-origin with the gateway |
| Windows / macOS (Tauri) | same React code and CSS; native menus and keyboard shortcuts; single instance; window state remembered; `http://tauri.localhost` / `tauri://localhost` origins |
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
- Accent values: mobile `accentStrong` #d63b16 / `accentText` #c23512 (light), #ff6a45 / #ff7a58 (dark) vs web
  `--brand-strong` #c4381a (light) / #ff6b47 (dark). Web values are the reference.
- Tabs: mobile Translate / History / Saved / You vs web Translate / Conversation / Voice / History / Saved (+ Settings).
- Mobile has screens web does not (onboarding, phrasebook, "You", my-languages): decide per feature in PROJECT_SPEC
  before replicating either way.

## 10. Not reproduced from Glossa
Camera, scan, documents, practice, insights, paid plan, sign-in, notifications; kit placeholder photos.
