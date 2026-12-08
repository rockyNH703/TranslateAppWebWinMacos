/// <reference types="vitest/config" />
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import pkg from "./package.json" with { type: "json" };

// Set by `tauri dev` when developing on a remote device; unset for web and desktop dev on this machine.
const tauriDevHost = process.env.TAURI_DEV_HOST;

/**
 * The first screen's fonts (Onest for UI text, Fraunces for the ink card) are otherwise discovered only after the
 * JavaScript has run and the CSS applied (about 1 s into a cold load); preloading fetches them alongside the bundle.
 */
const FIRST_SCREEN_FONTS = /\/(onest|fraunces)-latin-wght-normal-[\w-]+\.woff2$/;
function preloadFirstScreenFonts(): Plugin {
  return {
    name: "verba:preload-first-screen-fonts",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const fonts = Object.keys(ctx.bundle ?? {}).filter((file) => FIRST_SCREEN_FONTS.test(`/${file}`));
        return fonts.map((file) => ({
          tag: "link",
          attrs: { rel: "preload", as: "font", type: "font/woff2", href: `/${file}`, crossorigin: "" },
          injectTo: "head" as const,
        }));
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadFirstScreenFonts()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  // Keep Rust errors visible when running under `tauri dev`.
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    host: tauriDevHost || false,
    hmr: tauriDevHost ? { protocol: "ws", host: tauriDevHost, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
    fs: {
      // Vite's defaults, plus *.txt: the dev server would otherwise serve local credential notes kept in the
      // project folder (e.g. ollalink_apis.txt) to anyone who can reach it (LAN under --host or TAURI_DEV_HOST).
      deny: [".env", ".env.*", "*.{crt,pem,key,p12,pfx,cer,der}", ".npmrc", ".yarnrc.yml", "**/.git/**", "*.txt"],
    },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    // Tailwind v4 needs Safari 16.4+ (macOS 13 WKWebView); WebView2 is evergreen Chromium.
    target: ["es2022", "chrome111", "safari16.4", "firefox128", "edge111"],
    sourcemap: false,
  },
  test: {
    environment: "jsdom",
    // Separate processes: the default thread pool intermittently loses the suite context on Windows.
    pool: "forks",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
    restoreMocks: true,
  },
});
