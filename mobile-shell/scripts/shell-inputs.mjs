/**
 * The git-ignored inputs both mobile shells share (scripts/android-build.mjs, scripts/ios-build.mjs):
 *   - www/: the "Can't reach Verba" page, copied from the desktop shell (src-tauri/shell), with config.js (its address)
 *     and a Content-Security-Policy meta tag (the page may only run its own files and ask the service's health check);
 *   - capacitor.config.json: server.url = the frontend, Capacitor's cookie and HTTP plugins off.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SHELL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB_ROOT = path.resolve(SHELL, "..");
const ERROR_PAGE_FILES = ["loader.css", "loader.js"];
export const APP_ID = "com.verba.translator";

/** The frontend's origin: https, a lowercase host name, no port, path, query or user info. */
export function frontendOrigin(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const origin = url.origin;
  return /^https:\/\/[a-z0-9.-]+$/.test(origin) && raw.replace(/\/$/, "") === origin ? origin : null;
}

/** The error page's policy; Android also sends it as a header, iOS (Capacitor's scheme handler) only has the meta tag. */
export function errorPageCsp(origin) {
  return `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src ${origin}; base-uri 'none'; form-action 'none'`;
}

export function errorPageHtml(html, origin) {
  const marker = '<meta charset="utf-8" />';
  if (!html.includes(marker)) throw new Error("src-tauri/shell/index.html has no charset meta tag to put the policy after");
  return html.replace(marker, `${marker}\n    <meta http-equiv="Content-Security-Policy" content="${errorPageCsp(origin)}" />`);
}

export function capacitorConfig(origin) {
  return {
    appId: APP_ID,
    appName: "Verba",
    webDir: "www",
    server: { url: origin, cleartext: false },
    // Service-worker requests go through the WebView like any other (not Capacitor's local server).
    android: { allowMixedContent: false, resolveServiceWorkerRequests: false },
    // Inspectable only in debug builds: VerbaViewController sets it again from the app's own DEBUG flag.
    ios: { webContentsDebuggingEnabled: false, allowsLinkPreview: false },
    // Page script must never read the HttpOnly session cookie (CapacitorCookies) or send native HTTP (CapacitorHttp).
    plugins: { CapacitorCookies: { disabled: true }, CapacitorHttp: { disabled: true } },
  };
}

export function writeInputs(origin) {
  const www = path.join(SHELL, "www");
  const source = path.join(WEB_ROOT, "src-tauri", "shell");
  mkdirSync(www, { recursive: true });
  for (const file of ERROR_PAGE_FILES) copyFileSync(path.join(source, file), path.join(www, file));
  writeFileSync(path.join(www, "index.html"), errorPageHtml(readFileSync(path.join(source, "index.html"), "utf8"), origin));
  writeFileSync(path.join(www, "config.js"), `window.VERBA_FRONTEND_URL = ${JSON.stringify(origin)};\n`);
  writeFileSync(path.join(SHELL, "capacitor.config.json"), `${JSON.stringify(capacitorConfig(origin), null, 2)}\n`);
}
