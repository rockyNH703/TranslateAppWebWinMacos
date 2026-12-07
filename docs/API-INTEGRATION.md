# API integration

The app never talks to a translation or speech provider directly. In live mode it calls the **TranslateApp
gateway** (separate repository, `F:\TranslateAppGateway`), which holds the provider key and is shared with the
mobile app. The app holds no secret: it gets a short-lived session token from the gateway.

## Modes

| `VITE_API_MODE` | What runs |
| --- | --- |
| `mock` (default) | Built-in demo adapters, no network. Voice records locally and shows a labelled sample transcript. |
| `live` | The gateway at `VITE_API_BASE_URL` (no trailing slash), e.g. `http://localhost:8787` in development. |

## What live mode uses

| Capability | Gateway endpoint | App code |
| --- | --- | --- |
| Session token (15 min, refreshed on 401) | `POST /v1/session` `{client_id, platform}` | `src/services/gateway/gateway.ts` |
| Text translation | `POST /v1/translate` | `src/services/translation/liveTranslationService.ts` |
| Supported languages (filters the picker) | `GET /v1/languages` | `src/features/languages/useSupportedLanguages.ts` |
| Listening (text-to-speech), system voice as fallback | `POST /v1/tts` | `src/hooks/useSpeak.ts` |
| Live speech-to-text with words as you speak | `WS /v1/asr/realtime` | `src/features/voice/useRealtimeAsr.ts`, `pcm16-worklet.ts`, `LiveVoice.tsx` |

Live speech: an AudioWorklet resamples the microphone to 16 kHz mono PCM16 and streams 100 ms binary frames.
The socket authenticates with the subprotocols `verba.v1` and `bearer.<token>`. The server sends
`ready`, `partial`, `final`, `committed` and `error` messages; when the user stops, the final transcript is
translated. Close codes map to clear messages: 1008 session, 1013 busy, 1011 and others connection lost.

The wire contract (snake_case, versioned `v1`) is `contract/api.ts` in the gateway repository. Language codes
follow the app's list; `zh` maps to the gateway's `zh-Hans`.

## Contracts the UI depends on

`src/services/translation/types.ts`

```ts
interface TranslateRequest { text: string; source: string /* code or "auto" */; target: string; signal?: AbortSignal }
interface TranslateResult { text: string; source: string; target: string; detected: boolean }
interface TranslationService { readonly kind: "mock" | "live"; translate(request: TranslateRequest): Promise<TranslateResult> }
```

Errors: adapters throw `AppError` (`src/services/errors.ts`) with a kind (`network`, `timeout`, `rate-limited`,
`server`, `invalid-request`, `invalid-response`, `permission-denied`, `unavailable`). Gateway error codes map to
these kinds in `gateway.ts`; the UI turns each kind into a clear message with a retry.

## Running it locally

1. Start the gateway (see its README): `node --env-file=.env src/server.ts` serves `http://localhost:8787`.
   Its `ALLOWED_ORIGINS` must include the app's origin (`http://localhost:5173`, `http://localhost:4173`).
2. In this project create `.env.local` with `VITE_API_MODE=live` and `VITE_API_BASE_URL=http://localhost:8787`.
3. `npm run dev`. Desktop: the CSP in `src-tauri/tauri.conf.json` allows `http://localhost:8787` and
   `ws://localhost:8787`; add the production gateway origin (`https://…` and `wss://…`) there before a release.

## Credentials and security

- The provider key lives only in the gateway's environment. Never put it in a `VITE_` variable, in
  `tauri.conf.json` or anywhere in this repository: anything in the client bundle or a desktop package is public.
- The app sends a random per-install `client_id` (localStorage `verba.clientId`); the session token it gets back
  is kept in memory only.
- Audio leaves the device only while the user is listening in live mode, and only to the gateway.
