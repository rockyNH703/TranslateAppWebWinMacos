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

describe("parseApiMode", () => {
  it("is mock unless live is asked for", () => {
    expect(parseApiMode(" LIVE ")).toBe("live");
    expect(parseApiMode("staging")).toBe("mock");
  });
});
