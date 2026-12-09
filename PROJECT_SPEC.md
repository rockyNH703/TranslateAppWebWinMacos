# PROJECT_SPEC.md — Verba translation app (one product, five platforms)

**Source of truth for product scope, features, architecture and status.** Design: [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).
Both Claude sessions read both files before starting work and update them in the same commit as the change they
describe. **Web is the master implementation**; Android/iOS and Windows/macOS replicate the finalized web version.
Detail owners (linked, not copied): API wire contract `TranslateAppGateway/contract/api.ts`; infrastructure and
operations `TranslateAppGateway/docs/INFRASTRUCTURE.md` and `docs/SECURITY-OPERATIONS.md`; security findings ledger and
live coordination in `F:\TranslateAppAndroidIOS\.claude-coordination\` (not in git).

## 1. Product
A calm, fast translator: type or speak, get the translation in a single "ink card", listen to it, keep history and saved
phrases. Users need no account; history and saved phrases stay on the device.

## 2. Platforms and repositories
| Platform | Tech | Repository | Role |
|---|---|---|---|
| Web | React 19 + TypeScript + Vite + Tailwind 4 + shadcn/ui | `rockyNH703/TranslateAppWebWinMacos` (this repo) | **master** |
| Windows, macOS | Tauri 2 wrapping the same React code (`src-tauri/`) | same repo | replicate web |
| Android, iOS | React Native + Expo | `rockyNH703/TranslateAppAndroidIOS` | replicate web |
| Gateway | Node 24 (TypeScript, `ws`, `pg`), Docker | `rockyNH703/TranslateAppGateway` | one backend for all five |

Every client talks only to the gateway; the OllaLink partner key lives only on the gateway (never in any client).

## 3. Architecture and API contract (v1, snake_case; full types in `contract/api.ts`)
| Endpoint | Purpose |
|---|---|
| `POST /v1/session` `{client_id, platform}` | 15-min bearer token (clients refresh on 401); legacy anonymous path, 410 `gone` once accounts are mandatory (P2). The gateway already verifies the auth service's Ed25519 account tokens (JWKS) |
| `GET /v1/languages` | supported languages per capability (translate / ASR / TTS) |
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
| Voice (live speech) | mic → live partial transcript; each confirmed sentence is translated while the user speaks (one request per sentence, max 2 in flight, shown in sentence order whatever order answers arrive, no repeat request for an unchanged sentence); Stop translates only the words still on screen, so the full translation (ordered join) is near-instant; a failed sentence is retried once, then shown with its text and a Retry button (never dropped); requests cancelled on a new session or leaving the screen; one history entry per session (full transcript + full translation); a session keeps the languages it started with; mic, worklet and socket start in parallel (audio queued until `ready`); 10 s connect timeout; hidden tab stops and delivers; a dropped session keeps its translated sentences and translates the rest; mic disabled with a reason for languages without ASR | **done, live in prod** (browser-verified) before sentence-level translation; sentence-level translation unit-tested 2026-12-08, not yet checked in a browser or prod |
| Listen (TTS) | gateway voice, system voice fallback; speech rate setting; one clip at a time app-wide (a double click costs one request); playback starts while the audio is still arriving (Media Source Extensions where `audio/mpeg` is supported: Chromium, Safari; whole-clip fallback elsewhere, e.g. Firefox); last 20 clips replay from memory without a request | done (browser-verified in prod) |
| Conversation | two speakers, each a language, turns translated to the other; typed or spoken (live speech in the active speaker's language, one mic at a time); a spoken turn's sentences are translated while the speaker talks, so on Stop the turn is added once (full text) already translated; if the confirmed words changed at the end, the whole turn is translated in one request instead | done in live mode (unit-tested; prod-checked before sentence pre-translation); demo mode keeps the mic disabled |
| History | automatic, grouped by day, max 300, clear all | done (device only) |
| Saved phrases | star from the ink card, max 500 | done (device only) |
| Settings | theme, speech rate, save-history toggle, shortcuts | done |
| Copy / share | copy translation | done |
| Accounts, sync, offline translation, camera/scan | — | out of scope |

## 5. Key user workflows
1. Open app → type → translation appears → Listen / Copy / Save. 2. Voice tab → tap mic (permission prompt) → speak →
words appear live → stop → translation. 3. Conversation → set both languages → each person types or speaks →
alternating translated bubbles. 4. History/Saved → revisit, copy, listen, delete.

## 6. Status (2026-12-08) — update rows, do not append duplicates
| Area | Done | In progress / pending | Blocked on owner |
|---|---|---|---|
| Web | live in production (quick-tunnel URL in `/opt/translateapp/PUBLIC_URL`); CI green; 111 tests; real-time pass 2026-12-08 (prod-verified: no mic/socket leaks, stall/offline recovery, Conversation voice turns, Listen, axe clean on all screens) | detected-language display (provider sends none) | — |
| Gateway | live; P1 hardening in prod 2026-12-09 (e21662f): account-token (JWT/JWKS) verification ready, per-user + per-address + global budgets (all-or-nothing, refunds, additive across instances), DB role `gw_rw` (no DDL), request IDs, no content caches; 117 tests, staging drill 19/19, contract 61/61, content canary clean in prod | provider busy rate (logged as `provider busy`) | stable hostname (named tunnel), alert destination |
| Windows | exe + NSIS installer built and tested against a local gateway | production build after web is final + stable hostname | code-signing certificate |
| macOS | code shared with Windows | build after web is final | a Mac, Apple Developer ID |
| Android | release APK built in WSL (CB2 392c9c6, arm64+x86_64, debug-signed); tsc/lint/jest + CI green; gateway v1 adapter (session, translate, SSE, ASR WS, TTS) | re-sync UI to final web (see DESIGN_SYSTEM divergences); production URL in EAS env | stable hostname, Expo login, store signing, test device |
| iOS | code complete in CB2 (same as Android), no build yet | re-sync UI to final web | Apple Developer + Expo (EAS) accounts |

## 7. Decisions (short; details in the coordination DECISIONS.md)
- One gateway for all clients; provider key server-side only; per-user + per-IP limits and budgets. Accounts become
  mandatory in P2 (owner, 2026-12-09); until then legacy anonymous sessions stay on for the transition.
- No translation or speech content is stored or logged anywhere we run (owner, 2026-12-09): no result caches, no history
  on the server, errors logged by name/code only.
- Web-first: web is the master implementation and visual reference (owner, 2026-12-08).
- Production on the shared VM 10.1.50.94 as an isolated `translateapp` compose project; NetSec AI and PadhAI untouched.
- Web build is same-origin (works with the changing quick-tunnel name); desktop/mobile need a stable hostname.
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
- Desktop installers unsigned (SmartScreen / Gatekeeper warnings).
- Mobile UI predates web-first and diverges in accent values, tabs and extra screens (DESIGN_SYSTEM §9).
- Privacy policy wording pending with the owner (options in CB2 `docs/owner-review/PRIVACY_POLICY_OPTIONS.md`).
