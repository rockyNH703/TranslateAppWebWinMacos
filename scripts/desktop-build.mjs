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
 * A release build then copies the installer to release/<windows|macos>/ with its SHA-256, and writes the update
 * channel files (release/<os>/channel/<target>/: latest.json, the update bundle and its signature) for
 * deploy/vm/push-desktop.sh in the gateway repo.
 *
 * macOS (docs/MACOS.md): builds a universal .app and .dmg (Apple silicon and Intel; another --target builds just one),
 * and one channel per architecture (darwin-aarch64, darwin-x86_64) with the same signed .app.tar.gz.
 *
 * Release signing, all kept outside the repo:
 *   Updates (required): TAURI_SIGNING_PRIVATE_KEY (+ _PASSWORD); when unset, read from ~/.verba/updater/verba-updater.key
 *     with its password DPAPI-protected for this Windows user (Windows) or in the login Keychain, service
 *     "verba-updater" (macOS).
 *   Windows code signing (Authenticode, optional until a certificate exists): VERBA_WINDOWS_CERT_THUMBPRINT (a code
 *     signing certificate in the user's store) or VERBA_WINDOWS_SIGN_COMMAND (e.g. Azure Trusted Signing); a release
 *     whose signature then isn't valid fails, unless VERBA_ALLOW_UNTRUSTED_SIGNATURE=1 (a test certificate).
 *   macOS (optional until a Developer ID exists): APPLE_SIGNING_IDENTITY (a "Developer ID Application" certificate in
 *     the keychain, or with APPLE_CERTIFICATE + _PASSWORD), notarized with an App Store Connect API key (APPLE_API_KEY +
 *     APPLE_API_ISSUER + APPLE_API_KEY_PATH) or a notarytool keychain profile (VERBA_NOTARY_PROFILE, made once with
 *     `xcrun notarytool store-credentials`); no Apple ID password ever goes on a command line. A signed build without
 *     notarization fails unless VERBA_SKIP_NOTARIZATION=1; the app, its update bundle and the .dmg are then checked
 *     with codesign, stapler, spctl.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const TAURI_DIR = path.join(ROOT, "src-tauri");
const BUILD_CONFIG = path.join(TAURI_DIR, "tauri.build.json");
const DEV_FRONTEND = "http://localhost:5173";
const LOOPBACK = new Set(["localhost", "127.0.0.1"]);
const UPDATE_TARGET = "windows-x86_64";
const TIMESTAMP_URL = "http://timestamp.digicert.com";
const KEYCHAIN_SERVICE = "verba-updater";
/** macOS build target -> the update channels (`{{target}}-{{arch}}`) its .app serves. */
const MAC_TARGETS = {
  "universal-apple-darwin": ["darwin-aarch64", "darwin-x86_64"],
  "aarch64-apple-darwin": ["darwin-aarch64"],
  "x86_64-apple-darwin": ["darwin-x86_64"],
};

const dev = process.argv.includes("--dev");
const mac = process.platform === "darwin";
const userArgs = process.argv.slice(2).filter((arg) => arg !== "--dev");
const hasArg = (...names) => userArgs.some((arg) => names.some((name) => arg === name || arg.startsWith(`${name}=`)));
// macOS release: a universal app and dmg unless the command line says otherwise.
const passThrough = [
  ...userArgs,
  ...(mac && !dev && !hasArg("--target", "-t") ? ["--target", "universal-apple-darwin"] : []),
  ...(mac && !dev && !hasArg("--bundles", "-b") ? ["--bundles", "app,dmg"] : []),
];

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

/** The update signing key for the bundler: from the environment, else this user's key folder. */
function updaterKeyEnv() {
  if (process.env.TAURI_SIGNING_PRIVATE_KEY) return {};
  const dir = process.env.VERBA_UPDATER_KEY_DIR || path.join(os.homedir(), ".verba", "updater");
  const key = path.join(dir, "verba-updater.key");
  if (!existsSync(key)) fail("no update signing key: set TAURI_SIGNING_PRIVATE_KEY (and _PASSWORD), or keep it in " + dir);
  const password = process.platform === "win32" ? dpapiPassword(dir) : mac ? keychainPassword() : "";
  if (!password) fail("couldn't read the update signing key's password");
  return { TAURI_SIGNING_PRIVATE_KEY: readFileSync(key, "utf8").trim(), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password };
}

/** Windows: the password, DPAPI-protected (CurrentUser): only this Windows user on this PC can read it back. */
function dpapiPassword(dir) {
  const file = path.join(dir, "verba-updater.key.password.dpapi");
  if (!existsSync(file)) return "";
  const read = `$s = Get-Content -LiteralPath $env:VERBA_KEY_PASSWORD | ConvertTo-SecureString; [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))`;
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", read], {
    env: { ...process.env, VERBA_KEY_PASSWORD: file },
    encoding: "utf8",
  });
  return result.status === 0 ? result.stdout.trim() : "";
}

/** macOS: the password from the login Keychain (macOS asks the user to allow access). */
function keychainPassword() {
  const result = spawnSync("security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-w"], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : "";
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
  publishCopy(built, "windows");
  writeChannel("windows", UPDATE_TARGET, version, built);
  console.log(`desktop-build: update channel files in release/windows/channel/ (publish with deploy/vm/push-desktop.sh)`);
}

/** release/<os>/<file> with <file>.sha256 (sha256sum format). */
function publishCopy(built, osDir) {
  const name = path.basename(built);
  const target = path.join(ROOT, "release", osDir);
  mkdirSync(target, { recursive: true });
  copyFileSync(built, path.join(target, name));
  const digest = createHash("sha256").update(readFileSync(built)).digest("hex");
  writeFileSync(path.join(target, `${name}.sha256`), `${digest}  ${name}\n`);
  console.log(`desktop-build: release/${osDir}/${name}\n  SHA-256 ${digest}`);
}

/** One update channel: release/<os>/channel/<target>/{latest.json, <version>/<file>, <version>/<file>.sig}. */
function writeChannel(osDir, target, version, built) {
  const name = path.basename(built);
  const signature = readFileSync(`${built}.sig`, "utf8").trim();
  const channel = path.join(ROOT, "release", osDir, "channel", target);
  mkdirSync(path.join(channel, version), { recursive: true });
  copyFileSync(built, path.join(channel, version, name));
  writeFileSync(path.join(channel, version, `${name}.sig`), `${signature}\n`);
  const latest = {
    version,
    notes: process.env.VERBA_RELEASE_NOTES?.trim() || `Verba ${version}`,
    pub_date: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    platforms: { [target]: { signature, url: `${origin}/desktop/${target}/${version}/${name}` } },
  };
  writeFileSync(path.join(channel, "latest.json"), `${JSON.stringify(latest, null, 2)}\n`);
}

/** Runs a macOS tool (codesign, xcrun, spctl, tar); its output goes to the console, a failure stops the release. */
function macTool(command, args, what) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.status !== 0) fail(`${what} failed (${command} ${args[0]})`);
}

/**
 * Notarization credentials: `args` for xcrun notarytool, and whether Tauri notarizes the app itself (the API key; Tauri
 * has no keychain-profile option, so with a profile this script notarizes the app). Null when none are set.
 */
function notaryAuth() {
  const env = process.env;
  if (env.APPLE_ID || env.APPLE_PASSWORD) {
    fail("APPLE_ID / APPLE_PASSWORD are not used (the password would show in the process list): set VERBA_NOTARY_PROFILE or the APPLE_API_KEY variables");
  }
  const apiKey = Boolean(env.APPLE_API_KEY || env.APPLE_API_ISSUER);
  const profile = env.VERBA_NOTARY_PROFILE?.trim();
  if (apiKey && profile) fail("set VERBA_NOTARY_PROFILE or the APPLE_API_KEY variables, not both");
  if (profile) return { args: ["--keychain-profile", profile], byTauri: false };
  if (!apiKey) return null;
  if (!env.APPLE_API_KEY || !env.APPLE_API_ISSUER || !env.APPLE_API_KEY_PATH) fail("set APPLE_API_KEY, APPLE_API_ISSUER and APPLE_API_KEY_PATH together");
  return { args: ["--key", env.APPLE_API_KEY_PATH, "--key-id", env.APPLE_API_KEY, "--issuer", env.APPLE_API_ISSUER], byTauri: true };
}

/**
 * Keychain-profile notarization: Tauri has signed the app; notarize and staple it here, then rebuild the update bundle
 * around the stapled app and sign it again with the update key (bound to `version`, like `tauri build` does).
 */
function notarizeAppWithProfile(app, updateBundle, version, notary, keyEnv) {
  const work = mkdtempSync(path.join(os.tmpdir(), "verba-notarize-"));
  try {
    const zip = path.join(work, "Verba.zip");
    macTool("ditto", ["-c", "-k", "--keepParent", app, zip], "zipping the app for notarization");
    macTool("xcrun", ["notarytool", "submit", zip, "--wait", ...notary.args], "notarizing the app");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  macTool("xcrun", ["stapler", "staple", app], "stapling the app");
  rmSync(`${updateBundle}.sig`, { force: true });
  // COPYFILE_DISABLE: no AppleDouble (._*) files in the archive.
  const tar = spawnSync("tar", ["-czf", updateBundle, "-C", path.dirname(app), path.basename(app)], { stdio: "inherit", env: { ...process.env, COPYFILE_DISABLE: "1" } });
  if (tar.status !== 0) fail("rebuilding the update bundle failed");
  const cli = path.join(ROOT, "node_modules", "@tauri-apps", "cli", "tauri.js");
  const sign = spawnSync(process.execPath, [cli, "signer", "sign", "--app-version", version, updateBundle], { stdio: "inherit", env: { ...process.env, ...keyEnv } });
  if (sign.status !== 0 || !existsSync(`${updateBundle}.sig`)) fail("signing the update bundle failed");
}

/** macOS signing as set in the environment; checked before the (long) build starts. */
function macSigning() {
  const identity = process.env.APPLE_SIGNING_IDENTITY?.trim() || "";
  const notary = notaryAuth();
  if (!identity && (notary || process.env.APPLE_CERTIFICATE)) fail("set APPLE_SIGNING_IDENTITY (the Developer ID Application identity) to sign");
  if (identity && !notary && process.env.VERBA_SKIP_NOTARIZATION !== "1") {
    fail("a Developer ID app must be notarized: set VERBA_NOTARY_PROFILE or the APPLE_API_KEY variables (VERBA_SKIP_NOTARIZATION=1 for a local test)");
  }
  if (!identity) console.warn("desktop-build: APPLE_SIGNING_IDENTITY is not set: the app is not signed, Gatekeeper blocks it on other Macs");
  return { identity, notary };
}

/** The bundle folder of a macOS build: target/<triple>/release/bundle. */
function macBundleDir() {
  const at = userArgs.findIndex((arg) => arg === "--target" || arg === "-t");
  const named = userArgs.find((arg) => arg.startsWith("--target=") || arg.startsWith("-t="))?.split("=")[1];
  const triple = named || (at >= 0 ? userArgs[at + 1] : "universal-apple-darwin");
  if (!MAC_TARGETS[triple]) fail(`unsupported macOS target ${triple} (one of ${Object.keys(MAC_TARGETS).join(", ")})`);
  return { triple, dir: path.join(TAURI_DIR, "target", triple, "release", "bundle") };
}

/**
 * Checks the signed (and notarized) app, signs, notarizes and staples the .dmg, then writes release/macos/<dmg> with
 * its .sha256 and the update channels release/macos/channel/darwin-<arch>/ (the same .app.tar.gz for each).
 */
function publishMac(version, { identity, notary }, keyEnv) {
  const { triple, dir } = macBundleDir();
  const app = path.join(dir, "macos", "Verba.app");
  const updateBundle = `${app}.tar.gz`;
  const dmgDir = path.join(dir, "dmg");
  const dmgName = existsSync(dmgDir) ? readdirSync(dmgDir).find((name) => name.startsWith(`Verba_${version}_`) && name.endsWith(".dmg")) : undefined;
  if (!existsSync(app) || !existsSync(`${updateBundle}.sig`) || !dmgName) fail(`no Verba.app, its signed update bundle or the .dmg in ${dir}`);
  const dmg = path.join(dmgDir, dmgName);
  if (identity) {
    macTool("codesign", ["--verify", "--deep", "--strict", "--verbose=2", app], "the app's code signature check");
    if (spawnSync("codesign", ["--verify", dmg]).status !== 0) {
      macTool("codesign", ["--sign", identity, "--timestamp", dmg], "signing the dmg");
    }
  }
  if (notary && !notary.byTauri) notarizeAppWithProfile(app, updateBundle, version, notary, keyEnv);
  if (notary) {
    macTool("xcrun", ["stapler", "validate", app], "the app's notarization ticket check");
    macTool("spctl", ["--assess", "--type", "execute", "--verbose=4", app], "Gatekeeper's check of the app");
    // The update bundle is what installed apps put in place: it must hold the stapled app too.
    const unpacked = mkdtempSync(path.join(os.tmpdir(), "verba-update-"));
    try {
      macTool("tar", ["-xzf", updateBundle, "-C", unpacked], "unpacking the update bundle");
      macTool("xcrun", ["stapler", "validate", path.join(unpacked, "Verba.app")], "the update bundle's notarization ticket check");
    } finally {
      rmSync(unpacked, { recursive: true, force: true });
    }
    macTool("xcrun", ["notarytool", "submit", dmg, "--wait", ...notary.args], "notarizing the dmg");
    macTool("xcrun", ["stapler", "staple", dmg], "stapling the dmg");
    macTool("spctl", ["--assess", "--type", "open", "--context", "context:primary-signature", "--verbose=4", dmg], "Gatekeeper's check of the dmg");
  }
  publishCopy(dmg, "macos");
  for (const target of MAC_TARGETS[triple]) writeChannel("macos", target, version, updateBundle);
  console.log(`desktop-build: update channel files in release/macos/channel/ (${MAC_TARGETS[triple].join(", ")}; publish with deploy/vm/push-desktop.sh)`);
}

const raw = process.env.VERBA_FRONTEND_URL?.trim() || (dev ? DEV_FRONTEND : "");
if (!raw) fail("set VERBA_FRONTEND_URL to the hosted Verba origin, e.g. https://verba.example.com");
const origin = frontendOrigin(raw);
const macSigned = mac && !dev ? macSigning() : null;
const version = writeConfig(origin);
console.log(`desktop-build: ${dev ? "dev" : "release"} shell for ${origin}`);
const keyEnv = dev ? {} : updaterKeyEnv();
runTauri(dev ? "dev" : "build", keyEnv);
if (macSigned) publishMac(version, macSigned, keyEnv);
else if (!dev) publishWindowsInstaller(version);
