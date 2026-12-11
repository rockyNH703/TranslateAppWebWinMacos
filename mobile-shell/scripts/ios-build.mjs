#!/usr/bin/env node
/**
 * Builds Verba for iOS (docs/IOS.md), the same thin Capacitor shell as Android around the hosted web app:
 *
 *   VERBA_FRONTEND_URL=https://verba.example.com npm run ios:sync                         # inputs + Xcode project (any OS)
 *   VERBA_FRONTEND_URL=https://verba.example.com npm run ios:test                         # policy tests + simulator build (Mac)
 *   VERBA_FRONTEND_URL=… VERBA_IOS_TEAM_ID=ABCDE12345 npm run ios:archive                 # signed App Store IPA (Mac)
 *
 * Writes the git-ignored inputs shared with Android (scripts/shell-inputs.mjs: www/, capacitor.config.json), runs
 * Capacitor's sync (copy only off a Mac: the Swift package links need macOS), and writes ios/App/Verba.local.xcconfig:
 * the frontend's host (Associated Domains) and the Apple team. Outputs go to dist/ with SHA-256 files.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_ID, frontendOrigin, SHELL, writeInputs } from "./shell-inputs.mjs";

const APP = path.join(SHELL, "ios", "App");
const BUILD = path.join(SHELL, "ios", "App", "build");

function fail(message) {
  console.error(`ios-build: ${message}`);
  process.exit(1);
}

/** The Apple Developer Team ID: ten upper-case letters or digits (empty: unsigned simulator builds only). */
export function teamId(raw) {
  const value = (raw ?? "").trim();
  return value === "" || /^[A-Z0-9]{10}$/.test(value) ? value : null;
}

/** Verba.local.xcconfig: the host the entitlements and the build check read; the team Xcode signs with. */
export function localXcconfig(origin, team) {
  const host = new URL(origin).host;
  return `// Written by scripts/ios-build.mjs for ${origin}; git-ignored.\nVERBA_HOST = ${host}\n${team ? `DEVELOPMENT_TEAM = ${team}\n` : ""}`;
}

/** App Store Connect export (xcodebuild -exportArchive): automatic signing with this team. */
export function exportOptions(team) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>method</key>
	<string>app-store-connect</string>
	<key>teamID</key>
	<string>${team}</string>
	<key>signingStyle</key>
	<string>automatic</string>
	<key>uploadSymbols</key>
	<true/>
</dict>
</plist>
`;
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { cwd: SHELL, stdio: "inherit", ...options });
  if (result.status !== 0) fail(`${command} ${commandArgs.join(" ")} failed`);
}

function capacitor(...commandArgs) {
  run(process.execPath, [path.join(SHELL, "node_modules", "@capacitor", "cli", "bin", "capacitor"), ...commandArgs]);
}

function xcodebuild(...commandArgs) {
  run("xcodebuild", ["-project", path.join(APP, "App.xcodeproj"), "-scheme", "App", ...commandArgs]);
}

if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const mode = args.includes("--archive") ? "archive" : args.includes("--test") ? "test" : "sync";
  const origin = frontendOrigin(process.env.VERBA_FRONTEND_URL?.trim() ?? "");
  if (!origin) fail("set VERBA_FRONTEND_URL to the hosted Verba origin, e.g. https://verba.example.com (https, no port or path)");
  const team = teamId(process.env.VERBA_IOS_TEAM_ID);
  if (team === null) fail("VERBA_IOS_TEAM_ID must be the 10-character Apple Developer Team ID");
  const mac = process.platform === "darwin";
  if (mode !== "sync" && !mac) fail(`--${mode} needs a Mac with Xcode (docs/IOS.md)`);
  if (mode === "archive" && !team) fail("--archive needs VERBA_IOS_TEAM_ID (the team that signs and uploads)");

  writeInputs(origin);
  capacitor(mac ? "sync" : "copy", "ios");
  writeFileSync(path.join(APP, "Verba.local.xcconfig"), localXcconfig(origin, team));
  if (!mac) {
    console.log(`ios-build: inputs and Xcode project for ${origin} written; build on a Mac (docs/IOS.md)`);
    process.exit(0);
  }

  run("swift", ["test", "--package-path", path.join(APP, "VerbaShellPolicy")]);
  if (mode === "test") {
    xcodebuild("-configuration", "Debug", "-destination", "generic/platform=iOS Simulator", "-derivedDataPath", BUILD, "CODE_SIGNING_ALLOWED=NO", "build");
  } else if (mode === "archive") {
    const archive = path.join(BUILD, "Verba.xcarchive");
    const exported = path.join(BUILD, "export");
    const options = path.join(BUILD, "ExportOptions.plist");
    mkdirSync(BUILD, { recursive: true });
    writeFileSync(options, exportOptions(team));
    xcodebuild("-configuration", "Release", "-destination", "generic/platform=iOS", "-archivePath", archive, "-allowProvisioningUpdates", "archive");
    run("xcodebuild", ["-exportArchive", "-archivePath", archive, "-exportPath", exported, "-exportOptionsPlist", options, "-allowProvisioningUpdates"]);
    const version = /MARKETING_VERSION = ([0-9.]+);/.exec(readFileSync(path.join(APP, "App.xcodeproj", "project.pbxproj"), "utf8"))?.[1] ?? "0.0.0";
    const ipa = path.join(exported, "App.ipa");
    if (!existsSync(ipa)) fail(`expected ${path.relative(SHELL, ipa)}`);
    const dist = path.join(SHELL, "dist");
    const name = `Verba_${version}_ios.ipa`;
    mkdirSync(dist, { recursive: true });
    copyFileSync(ipa, path.join(dist, name));
    const digest = createHash("sha256").update(readFileSync(ipa)).digest("hex");
    writeFileSync(path.join(dist, `${name}.sha256`), `${digest}  ${name}\n`);
    console.log(`ios-build: dist/${name} (${APP_ID}, team ${team})\n  SHA-256 ${digest}`);
  }
  console.log(`ios-build: ${mode} for ${origin}`);
}
