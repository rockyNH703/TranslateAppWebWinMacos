#!/usr/bin/env node
/**
 * Builds Verba for Android (docs/ANDROID.md), a thin Capacitor shell around the hosted web app:
 *
 *   VERBA_FRONTEND_URL=https://verba.example.com npm run android:build           # signed release APK + AAB
 *   VERBA_FRONTEND_URL=https://verba.example.com npm run android:build -- --debug # debug APK (WebView inspectable)
 *   VERBA_FRONTEND_URL=https://verba.example.com npm test                        # the shell's unit tests
 *
 * Writes the git-ignored inputs, then runs Capacitor's sync and the Gradle wrapper:
 *   - www/: the "Can't reach Verba" page, copied from the desktop shell (src-tauri/shell), with config.js (its address);
 *   - capacitor.config.json: server.url = the frontend, Capacitor's cookie and HTTP plugins off.
 * Release signing: the key in %USERPROFILE%\.verba\android (verba-release.jks, its password DPAPI-protected for this
 * Windows user), or VERBA_ANDROID_KEYSTORE + VERBA_ANDROID_KEYSTORE_PASSWORD. Outputs go to dist/ with SHA-256 files.
 * Needs JDK 21 (Capacitor 9) in JAVA_HOME and the Android SDK in ANDROID_HOME.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SHELL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ANDROID = path.join(SHELL, "android");
const WEB_ROOT = path.resolve(SHELL, "..");
const ERROR_PAGE_FILES = ["index.html", "loader.css", "loader.js"];
const MIN_JAVA = 21;

const args = process.argv.slice(2);
const mode = args.includes("--test") ? "test" : args.includes("--debug") ? "debug" : "release";

function fail(message) {
  console.error(`android-build: ${message}`);
  process.exit(1);
}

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

export function writeInputs(origin) {
  const www = path.join(SHELL, "www");
  mkdirSync(www, { recursive: true });
  for (const file of ERROR_PAGE_FILES) copyFileSync(path.join(WEB_ROOT, "src-tauri", "shell", file), path.join(www, file));
  writeFileSync(path.join(www, "config.js"), `window.VERBA_FRONTEND_URL = ${JSON.stringify(origin)};\n`);
  const config = {
    appId: "com.verba.translator",
    appName: "Verba",
    webDir: "www",
    server: { url: origin, cleartext: false },
    // Service-worker requests go through the WebView like any other (not Capacitor's local server).
    android: { allowMixedContent: false, resolveServiceWorkerRequests: false },
    // Page script must never read the HttpOnly session cookie (CapacitorCookies) or send native HTTP (CapacitorHttp).
    plugins: { CapacitorCookies: { disabled: true }, CapacitorHttp: { disabled: true } },
  };
  writeFileSync(path.join(SHELL, "capacitor.config.json"), `${JSON.stringify(config, null, 2)}\n`);
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { cwd: SHELL, stdio: "inherit", shell: process.platform === "win32", ...options });
  if (result.status !== 0) fail(`${command} ${commandArgs.join(" ")} failed`);
}

function checkJava() {
  const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, "bin", "java") : "java";
  const result = spawnSync(java, ["-version"], { encoding: "utf8" });
  const major = Number(/version "(\d+)/.exec(`${result.stderr}${result.stdout}`)?.[1] ?? 0);
  if (major < MIN_JAVA) fail(`Capacitor 9 needs JDK ${MIN_JAVA} or newer; JAVA_HOME has ${major || "none"}. Set JAVA_HOME to a JDK ${MIN_JAVA}.`);
}

/** The release key's path and password: from the environment, else this Windows user's key folder (DPAPI). */
function signingEnv() {
  if (process.env.VERBA_ANDROID_KEYSTORE && process.env.VERBA_ANDROID_KEYSTORE_PASSWORD) return {};
  const dir = process.env.VERBA_ANDROID_KEY_DIR || path.join(os.homedir(), ".verba", "android");
  const keystore = path.join(dir, "verba-release.jks");
  const password = path.join(dir, "verba-release.jks.password.dpapi");
  if (process.platform !== "win32" || !existsSync(keystore) || !existsSync(password)) {
    fail(`no release key: set VERBA_ANDROID_KEYSTORE and VERBA_ANDROID_KEYSTORE_PASSWORD, or keep it in ${dir}`);
  }
  const read = `$s = Get-Content -LiteralPath $env:VERBA_KEY_PASSWORD | ConvertTo-SecureString; [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))`;
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", read], {
    env: { ...process.env, VERBA_KEY_PASSWORD: password },
    encoding: "utf8",
  });
  if (result.status !== 0 || !result.stdout.trim()) fail("couldn't read the release key's password");
  return { VERBA_ANDROID_KEYSTORE: keystore, VERBA_ANDROID_KEYSTORE_PASSWORD: result.stdout.trim() };
}

function gradle(tasks, origin, extraEnv = {}) {
  // Full path: a shell with NoDefaultCurrentDirectoryInExePath set does not look in the current folder.
  const wrapper = process.platform === "win32" ? `"${path.join(ANDROID, "gradlew.bat")}"` : "./gradlew";
  run(wrapper, [...tasks, `-PverbaFrontendUrl=${origin}`, "--console=plain"], { cwd: ANDROID, env: { ...process.env, ...extraEnv } });
}

/** dist/<name> and dist/<name>.sha256 (sha256sum format). */
function publish(built, name) {
  if (!existsSync(built)) fail(`expected ${path.relative(SHELL, built)}`);
  const dist = path.join(SHELL, "dist");
  mkdirSync(dist, { recursive: true });
  copyFileSync(built, path.join(dist, name));
  const digest = createHash("sha256").update(readFileSync(built)).digest("hex");
  writeFileSync(path.join(dist, `${name}.sha256`), `${digest}  ${name}\n`);
  console.log(`android-build: dist/${name}\n  SHA-256 ${digest}`);
}

if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const origin = frontendOrigin(process.env.VERBA_FRONTEND_URL?.trim() ?? "");
  if (!origin) fail("set VERBA_FRONTEND_URL to the hosted Verba origin, e.g. https://verba.example.com (https, no port or path)");
  checkJava();
  writeInputs(origin);
  run(process.execPath, [path.join(SHELL, "node_modules", "@capacitor", "cli", "bin", "capacitor"), "sync", "android"], { shell: false });
  const version = /versionName "([^"]+)"/.exec(readFileSync(path.join(ANDROID, "app", "build.gradle"), "utf8"))?.[1] ?? "0.0.0";
  const outputs = path.join(ANDROID, "app", "build", "outputs");
  if (mode === "test") {
    gradle(["testDebugUnitTest"], origin);
  } else if (mode === "debug") {
    gradle(["testDebugUnitTest", "assembleDebug"], origin);
    publish(path.join(outputs, "apk", "debug", "app-debug.apk"), `Verba_${version}_android-debug.apk`);
  } else {
    gradle(["testDebugUnitTest", "assembleRelease", "bundleRelease"], origin, signingEnv());
    publish(path.join(outputs, "apk", "release", "app-release.apk"), `Verba_${version}_android.apk`);
    publish(path.join(outputs, "bundle", "release", "app-release.aab"), `Verba_${version}_android.aab`);
  }
  console.log(`android-build: ${mode} shell for ${origin}`);
}
