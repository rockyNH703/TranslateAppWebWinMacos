/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "mock" (default) or "live". See .env.example. */
  readonly VITE_API_MODE?: string;
  /** Public base URL of the translation backend. Never a secret. */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Injected by Vite from package.json at build time. */
declare const __APP_VERSION__: string;
