import assert from "node:assert/strict";
import { test } from "node:test";
import { frontendOrigin } from "./android-build.mjs";

test("takes only an https origin with a plain host as the frontend", () => {
  assert.equal(frontendOrigin("https://verba.example.com"), "https://verba.example.com");
  assert.equal(frontendOrigin("https://verba.example.com/"), "https://verba.example.com");
  for (const bad of ["", "http://verba.example.com", "https://verba.example.com:8443", "https://verba.example.com/app", "https://a@verba.example.com", "https://verba.example.com?x=1", "https://VERBA.example.com", "not a url"]) {
    assert.equal(frontendOrigin(bad), null, bad);
  }
});
