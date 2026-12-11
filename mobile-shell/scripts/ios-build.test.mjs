import assert from "node:assert/strict";
import { test } from "node:test";
import { exportOptions, localXcconfig, teamId } from "./ios-build.mjs";

test("takes only a 10-character Apple team ID (or none, for unsigned simulator builds)", () => {
  assert.equal(teamId("ABCDE12345"), "ABCDE12345");
  assert.equal(teamId(" ABCDE12345 "), "ABCDE12345");
  assert.equal(teamId(undefined), "");
  for (const bad of ["abcde12345", "ABCDE1234", "ABCDE123456", "ABCDE 1234", "$(EVIL)"]) assert.equal(teamId(bad), null, bad);
});

test("the xcconfig names the frontend host for Associated Domains, and the team only when given", () => {
  assert.equal(localXcconfig("https://verba.example.com", ""), "// Written by scripts/ios-build.mjs for https://verba.example.com; git-ignored.\nVERBA_HOST = verba.example.com\n");
  assert.match(localXcconfig("https://verba.example.com", "ABCDE12345"), /\nDEVELOPMENT_TEAM = ABCDE12345\n$/);
});

test("exports for App Store Connect with the team's automatic signing", () => {
  const plist = exportOptions("ABCDE12345");
  assert.match(plist, /<key>method<\/key>\s*<string>app-store-connect<\/string>/);
  assert.match(plist, /<key>teamID<\/key>\s*<string>ABCDE12345<\/string>/);
});
