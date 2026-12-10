# Verba

A calm, fast translation app for **web, Windows and macOS**, built from **one React + TypeScript codebase** and
wrapped with **Tauri 2** for the desktop. The visual language follows the Glossa translator UI kit: off-white
pages, white cards, one deep ink card that carries the translation, and a single vermilion accent.

| Platform | Status |
| --- | --- |
| Web | Built and tested (unit, component, end-to-end, accessibility, responsive) |
| Windows | Desktop code complete (Tauri 2). Build and test pending, by owner decision |
| macOS | Desktop code complete (menus, microphone permission, entitlements). Build pending on a Mac |

The translation backend exists but its API is not connected yet: the app runs on **demo adapters**
(clearly labelled "Demo mode" in the UI). See [docs/API-INTEGRATION.md](docs/API-INTEGRATION.md).

## Features

- **Accounts** (mandatory): sign in, create an account (email confirmation), forgot and reset password, sign out
  (all tabs), delete account. Every screen needs a session. No captcha: the auth service
  protects accounts with per-IP rate limits, mandatory email verification and a global hourly cap on account emails
  (sent through OllaStack Agent Mail).
- **Translate**: language bar with swap, translate-while-typing (or a Translate button), character count, copy,
  listen, and clear loading, empty and error states.
- **Languages**: searchable picker for 104 languages (English or native names, accent-insensitive), recent and
  popular sections, keyboard navigation.
- **Privacy**: no translation content is stored on the device (no history, no saved phrases); text and results
  live in memory and are cleared at sign-out.
- **Voice**: real microphone recording with level meter and permission, no-device and unsupported states.
  Speech-to-text waits for the speech API (nothing is faked outside the labelled demo mode).
- **Conversation**: two people, two languages, alternating turns, retry on failure.
- **Settings**: account (sign out, delete), theme (system, light, dark), default languages, typing behaviour,
  reading speed, privacy, keyboard shortcuts, about.
- **Desktop**: single instance, remembered window size and position, native clipboard, native theme, macOS menu bar.

## Stack

React 19, TypeScript 6, Vite 8, Tailwind CSS 4, shadcn/ui (Radix), Lucide, Zustand, TanStack Query, wouter
(routing), Tauri 2 (Rust). Tests: Vitest, Testing Library, Playwright, axe-core.

## Getting started

Requirements: Node.js 22.12 or newer, npm.

```bash
npm install
npm run dev            # http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Web app with hot reload |
| `npm run build` | Type-check and build the web app into `dist/` |
| `npm run preview` | Serve the production build on http://localhost:4173 |
| `npm run typecheck` | TypeScript project check |
| `npm run lint` | ESLint |
| `npm test` | Unit, component and integration tests (Vitest) |
| `npm run test:e2e` | End-to-end tests against the production build (Playwright; run `npx playwright install chromium` once) |
| `npm run check` | Typecheck, lint and tests together |
| `npm run desktop:dev` | Desktop app in development (needs Rust, see [docs/DESKTOP.md](docs/DESKTOP.md)) |
| `npm run desktop:build` | Desktop installers for the current OS |

## Configuration

Copy `.env.example` to `.env.local`. Only public values belong there: everything prefixed `VITE_` ends up in
the client bundle.

| Variable | Values | Default |
| --- | --- | --- |
| `VITE_API_MODE` | `mock` (demo adapters, no network) or `live` (real backend) | `mock` |
| `VITE_API_BASE_URL` | Public base URL of the backend | empty |

## Project structure

```
src/
  app/          App root, routes, navigation, services context, theme sync
  components/   Shell (sidebar, tab bar), ink card, language tag, shared UI; ui/ holds shadcn primitives
  features/     auth, translate, languages, voice, conversation, settings, shortcuts
  services/     Auth, translation and speech contracts, mock and live adapters, gateway, HTTP client, errors
  platform/     Web vs desktop differences (clipboard, native menu events, native theme)
  hooks/ lib/   Small shared hooks and helpers
src-tauri/      Rust shell, tauri.conf.json, capabilities, icons, macOS plist files
e2e/            Playwright tests
docs/           Design spec, API integration, desktop builds
```

## Deploying the web app

`npm run build` produces a static site in `dist/`. Any static host works; configure a fallback to `index.html`
so deep links such as `/voice` or `/reset-password?token=…` load. Recommended response headers: a Content-Security-Policy matching the one
in `src-tauri/tauri.conf.json` (plus your API origin in `connect-src`), `X-Content-Type-Options: nosniff` and
`Referrer-Policy: strict-origin-when-cross-origin`. No hosting credentials were provided, so the app has not
been deployed yet.

## Documentation

- [PROJECT_SPEC.md](PROJECT_SPEC.md): product scope, features, API contract, status (shared source of truth, all platforms)
- [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md): Glossa-based tokens, typography, components, screens, responsive rules (shared source of truth)
- [API integration](docs/API-INTEGRATION.md): contracts, what is waiting for the API, how to connect it
- [Desktop builds](docs/DESKTOP.md): Windows and macOS prerequisites, builds, signing
