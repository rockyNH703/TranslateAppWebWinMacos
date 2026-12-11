import assert from "node:assert/strict";
import { test } from "node:test";
import { capacitorConfig, errorPageHtml, frontendOrigin } from "./shell-inputs.mjs";

test("takes only an https origin with a plain host as the frontend", () => {
  assert.equal(frontendOrigin("https://verba.example.com"), "https://verba.example.com");
  assert.equal(frontendOrigin("https://verba.example.com/"), "https://verba.example.com");
  for (const bad of ["", "http://verba.example.com", "https://verba.example.com:8443", "https://verba.example.com/app", "https://a@verba.example.com", "https://verba.example.com?x=1", "https://VERBA.example.com", "not a url"]) {
    assert.equal(frontendOrigin(bad), null, bad);
  }
});

test("the error page may only run its own files and ask the frontend", () => {
  const html = errorPageHtml('<head>\n    <meta charset="utf-8" />\n</head>', "https://verba.example.com");
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self';[^"]*connect-src https:\/\/verba\.example\.com;/);
  assert.throws(() => errorPageHtml("<head></head>", "https://verba.example.com"));
});

test("both shells load the frontend with Capacitor's cookie and HTTP plugins off and no inspectable release", () => {
  const config = capacitorConfig("https://verba.example.com");
  assert.deepEqual(config.server, { url: "https://verba.example.com", cleartext: false });
  assert.deepEqual(config.plugins, { CapacitorCookies: { disabled: true }, CapacitorHttp: { disabled: true } });
  assert.equal(config.ios.webContentsDebuggingEnabled, false);
  assert.equal(config.appId, "com.verba.translator");
});
