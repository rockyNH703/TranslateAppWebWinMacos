import { describe, expect, it } from "vitest";
import { parseApiMode, parseBaseUrl } from "@/config/env";

describe("parseBaseUrl", () => {
  it("accepts http(s) URLs and drops trailing slashes", () => {
    expect(parseBaseUrl("https://gateway.example.com/", true)).toBe("https://gateway.example.com");
    expect(parseBaseUrl("http://10.0.2.2:8787", false)).toBe("http://10.0.2.2:8787");
  });

  it("rejects empty, malformed and non-http values", () => {
    expect(parseBaseUrl(undefined, false)).toBeNull();
    expect(parseBaseUrl("not a url", false)).toBeNull();
    expect(parseBaseUrl("javascript:alert(1)", false)).toBeNull();
  });

  it("refuses cleartext to another host in a release build, so tokens and audio are never sent in clear", () => {
    expect(parseBaseUrl("http://gateway.example.com", true)).toBeNull();
    expect(parseBaseUrl("http://localhost:8787", true)).toBe("http://localhost:8787");
    expect(parseBaseUrl("http://127.0.0.1:8787", true)).toBe("http://127.0.0.1:8787");
  });
});

describe("parseBaseUrl same-origin", () => {
  it("uses the page's own origin, still under the release TLS rule", () => {
    expect(parseBaseUrl("same-origin", true, "https://abc-def.trycloudflare.com")).toBe("https://abc-def.trycloudflare.com");
    expect(parseBaseUrl("same-origin", true, "http://localhost:4173")).toBe("http://localhost:4173");
    // The desktop app's own origin is not a gateway: refused, so desktop builds need an explicit URL.
    expect(parseBaseUrl("same-origin", true, "http://tauri.localhost")).toBeNull();
    expect(parseBaseUrl("same-origin", true, "tauri://localhost")).toBeNull();
    expect(parseBaseUrl("same-origin", true, "")).toBeNull(); // no page origin (no window)
  });
});

describe("parseApiMode in a release build", () => {
  it("is live unless mock is asked for explicitly, so a build without the setting never ships demo accounts", () => {
    expect(parseApiMode(undefined, true)).toBe("live");
    expect(parseApiMode("staging", true)).toBe("live");
    expect(parseApiMode("mock", true)).toBe("mock");
    expect(parseApiMode(undefined, false)).toBe("mock");
  });
});

describe("parseApiMode", () => {
  it("is mock unless live is asked for", () => {
    expect(parseApiMode(" LIVE ")).toBe("live");
    expect(parseApiMode("staging")).toBe("mock");
  });
});
