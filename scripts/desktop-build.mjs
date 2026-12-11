#!/usr/bin/env node
/**
 * Builds the Verba desktop shell for one hosted frontend, or runs it in development.
 *
 *   VERBA_FRONTEND_URL=https://verba.example.com npm run desktop:build:release
 *   npm run desktop:dev        (--dev; VERBA_FRONTEND_URL defaults to the Vite dev server, http://localhost:5173)
 *
 * The address is baked in at build time through two git-ignored files:
 *   src-tauri/shell/config.js    the loader page's address
 *   src-tauri/tauri.build.json   merged into tauri.conf.json: the loader's CSP (connect-src that origin only), the one
 *                                capability that lets that origin call the shell, and the origin the Rust navigation
 *                                guard keeps in the window (plugins.verba-shell.frontendUrl)
 *                                (plus the update channel and its public key, src-tauri/updater-key.pub)
 * A release build then copies the Windows installer to release/windows/ with its SHA-256, and writes the update
 * channel files (release/windows/channel/: latest.json, the installer and its signature) for deploy/vm/push-desktop.sh
 * in the gateway repo.
 *
 * Release signing, both kept outside the repo:
 *   Updates (required): TAURI_SIGNING_PRIVATE_KEY (+ _PASSWORD); when unset on Windows, read from
 *     %USERPROFILE%\.verba\updater (verba-updater.key, its password DPAPI-protected for this Windows user).
 *   Windows code signing (Authenticode, optional until a certificate exists): VERBA_WINDOWS_CERT_THUMBPRINT (a code
 *     signing certificate in the user's store) or VERBA_WINDOWS_SIGN_COMMAND (e.g. Azure Trusted Signing); a release
 *     whose signature then isn't valid fails, unless VERBA_ALLOW_UNTRUSTED_SIGNATURE=1 (a test certificate).
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const TAURI_DIR = path.join(ROOT, "src-tauri");
const BUILD_CONFIG = path.join(TAURI_DIR, "tauri.build.json");
const DEV_FRONTEND = "http://localhost:5173";
const LOOPBACK = new Set(["localhost", "127.0.0.1"]);
const UPDATE_TARGET = "windows-x86_64";
const TIMESTAMP_URL = "http://timestamp.digicert.com";

const dev = process.argv.includes("--dev");
const passThrough = process.argv.slice(2).filter((arg) => arg !== "--dev");

function fail(message) {
  console.error(`desktop-build: ${message}`);
  process.exit(1);
}

/** The frontend's origin: https only (plain http only for this machine, and only with --dev), no path. */
function frontendOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`VERBA_FRONTEND_URL is not a URL: ${value}`);
  }
  const localDev = dev && url.protocol === "http:" && LOOPBACK.has(url.hostname);
  if (url.protocol !== "https:" && !localDev) fail("VERBA_FRONTEND_URL must be https:// (http://localhost only with --dev)");
  if (url.origin !== value.replace(/\/$/, "")) fail(`VERBA_FRONTEND_URL must be an origin only, like ${url.origin}`);
  return url.origin;
}

/** The base CSP with connect-src narrowed to the frontend: the loader only checks that it answers. */
function loaderCsp(baseCsp, origin) {
  const directives = baseCsp.split(";").map((directive) => directive.trim()).filter(Boolean);
  if (!directives.some((directive) => directive.startsWith("connect-src "))) fail("tauri.conf.json's CSP has no connect-src");
  return directives.map((directive) => (directive.startsWith("connect-src ") ? `connect-src ${origin}` : directive)).join("; ");
}

/** Everything the hosted web app may ask of the shell; the bundled loader gets no capability at all. */
function frontendCapability(origin) {
  return {
    identifier: "hosted-frontend",
    description: `The hosted Verba web app (${origin}) in the main window: browser sign-in, the shell version, the title-bar theme.`,
    windows: ["main"],
    remote: { urls: [`${origin}/*`] },
    permissions: [
      "allow-desktop-auth-listen",
      "allow-desktop-auth-cancel",
      "allow-shell-info",
      // Shell updates: the status, and "install now" (only a newer, signature-checked version; src-tauri/src/updater.rs).
      "allow-shell-update-status",
      "allow-shell-update-install",
      // Event listening can't be narrowed to one event name; the shell emits "desktop-auth", "shell-update" (and "menu" on macOS).
      "core:event:allow-listen",
      "core:event:allow-unlisten",
      // The native title bar follows the app's light / dark setting (src/platform/desktop.ts).
      "core:window:allow-set-theme",
      { identifier: "opener:allow-open-url", allow: [{ url: `${origin}/*` }] },
    ],
  };
}

function writeConfig(origin) {
  const base = JSON.parse(readFileSync(path.join(TAURI_DIR, "tauri.conf.json"), "utf8"));
  const pubkey = readFileSync(path.join(TAURI_DIR, "updater-key.pub"), "utf8").trim();
  const config = {
    app: { security: { csp: loaderCsp(base.app.security.csp, origin), capabilities: [frontendCapability(origin)] } },
    bundle: { createUpdaterArtifacts: !dev, windows: windowsSigning() },
    plugins: {
      "verba-shell": { frontendUrl: origin },
      updater: {
        pubkey,
        endpoints: [`${origin}/desktop/{{target}}-{{arch}}/latest.json`],
        // The signature must name the announced version: a crafted latest.json can't pass off an older signed build.
        requireSignedVersion: true,
        windows: { installMode: "passive" },
      },
    },
  };
  writeFileSync(BUILD_CONFIG, `${JSON.stringify(config, null, 2)}\n`);
  const loaderConfig = `// Generated by scripts/desktop-build.mjs (not committed): the hosted Verba web app.\nwindow.VERBA_FRONTEND_URL = ${JSON.stringify(origin)};\n`;
  writeFileSync(path.join(TAURI_DIR, "shell", "config.js"), loaderConfig);
  return base.version;
}

/** Authenticode settings for the bundler: a certificate in the user's store, or a custom command; none = unsigned. */
function windowsSigning() {
  const thumbprint = process.env.VERBA_WINDOWS_CERT_THUMBPRINT?.trim();
  const signCommand = process.env.VERBA_WINDOWS_SIGN_COMMAND?.trim();
  if (thumbprint && signCommand) fail("set VERBA_WINDOWS_CERT_THUMBPRINT or VERBA_WINDOWS_SIGN_COMMAND, not both");
  if (thumbprint) {
    if (!/^[0-9A-Fa-f]{40}$/.test(thumbprint)) fail("VERBA_WINDOWS_CERT_THUMBPRINT must be a 40-character SHA-1 thumbprint");
    return { certificateThumbprint: thumbprint, digestAlgorithm: "sha256", timestampUrl: process.env.VERBA_WINDOWS_TIMESTAMP_URL?.trim() || TIMESTAMP_URL };
  }
  return signCommand ? { signCommand } : {};
}
const codeSigned = () => Boolean(process.env.VERBA_WINDOWS_CERT_THUMBPRINT?.trim() || process.env.VERBA_WINDOWS_SIGN_COMMAND?.trim());

/** The update signing key for the bundler: from the environment, else this Windows user's key folder. */
function updaterKeyEnv() {
  if (process.env.TAURI_SIGNING_PRIVATE_KEY) return {};
  const dir = process.env.VERBA_UPDATER_KEY_DIR || path.join(os.homedir(), ".verba", "updater");
  const key = path.join(dir, "verba-updater.key");
  const password = path.join(dir, "verba-updater.key.password.dpapi");
  if (process.platform !== "win32" || !existsSync(key) || !existsSync(password)) {
    fail("no update signing key: set TAURI_SIGNING_PRIVATE_KEY (and _PASSWORD), or keep it in " + dir);
  }
  // DPAPI (CurrentUser): only this Windows user on this PC can read the password back.
  const read = `$s = Get-Content -LiteralPath $env:VERBA_KEY_PASSWORD | ConvertTo-SecureString; [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))`;
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", read], {
    env: { ...process.env, VERBA_KEY_PASSWORD: password },
    encoding: "utf8",
  });
  if (result.status !== 0 || !result.stdout.trim()) fail("couldn't read the update signing key's password");
  return { TAURI_SIGNING_PRIVATE_KEY: readFileSync(key, "utf8").trim(), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: result.stdout.trim() };
}

function runTauri(command, extraEnv = {}) {
  const cli = path.join(ROOT, "node_modules", "@tauri-apps", "cli", "tauri.js");
  const result = spawnSync(process.execPath, [cli, command, "--config", BUILD_CONFIG, ...passThrough], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/** The installer's Authenticode status ("Valid", "NotSigned", "UnknownError" for an untrusted root, …) and signer. */
function authenticode(file) {
  const read = `$s = Get-AuthenticodeSignature -LiteralPath $env:VERBA_SIGNED_FILE; "$($s.Status)|$($s.SignerCertificate.Subject)"`;
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", read], {
    env: { ...process.env, VERBA_SIGNED_FILE: file },
    encoding: "utf8",
  });
  const [status = "Unknown", signer = ""] = result.stdout.trim().split("|");
  return { status, signer };
}

/**
 * release/windows/Verba_<version>_x64-setup.exe with its .sha256 (sha256sum format), and the update channel:
 * release/windows/channel/{latest.json, <version>/installer, <version>/installer.sig}, served at <origin>/desktop/.
 */
function publishWindowsInstaller(version) {
  const name = `Verba_${version}_x64-setup.exe`;
  const built = path.join(TAURI_DIR, "target", "release", "bundle", "nsis", name);
  if (!existsSync(built)) {
    console.log(`desktop-build: no ${name} (not a Windows build); nothing copied.`);
    return;
  }
  const signed = authenticode(built);
  console.log(`desktop-build: Authenticode ${signed.status}${signed.signer ? ` (${signed.signer})` : ""}`);
  if (codeSigned() && signed.status !== "Valid" && process.env.VERBA_ALLOW_UNTRUSTED_SIGNATURE !== "1") {
    fail(`the installer's code signature is ${signed.status}, not Valid`);
  }
  const target = path.join(ROOT, "release", "windows");
  mkdirSync(target, { recursive: true });
  copyFileSync(built, path.join(target, name));
  const digest = createHash("sha256").update(readFileSync(built)).digest("hex");
  writeFileSync(path.join(target, `${name}.sha256`), `${digest}  ${name}\n`);
  console.log(`desktop-build: release/windows/${name}\n  SHA-256 ${digest}`);

  const signature = readFileSync(`${built}.sig`, "utf8").trim();
  const channel = path.join(target, "channel", UPDATE_TARGET);
  mkdirSync(path.join(channel, version), { recursive: true });
  copyFileSync(built, path.join(channel, version, name));
  writeFileSync(path.join(channel, version, `${name}.sig`), `${signature}\n`);
  const latest = {
    version,
    notes: process.env.VERBA_RELEASE_NOTES?.trim() || `Verba ${version}`,
    pub_date: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    platforms: { [UPDATE_TARGET]: { signature, url: `${origin}/desktop/${UPDATE_TARGET}/${version}/${name}` } },
  };
  writeFileSync(path.join(channel, "latest.json"), `${JSON.stringify(latest, null, 2)}\n`);
  console.log(`desktop-build: update channel files in release/windows/channel/ (publish with deploy/vm/push-desktop.sh)`);
}

const raw = process.env.VERBA_FRONTEND_URL?.trim() || (dev ? DEV_FRONTEND : "");
if (!raw) fail("set VERBA_FRONTEND_URL to the hosted Verba origin, e.g. https://verba.example.com");
const origin = frontendOrigin(raw);
const version = writeConfig(origin);
console.log(`desktop-build: ${dev ? "dev" : "release"} shell for ${origin}`);
runTauri(dev ? "dev" : "build", dev ? {} : updaterKeyEnv());
if (!dev) publishWindowsInstaller(version);
