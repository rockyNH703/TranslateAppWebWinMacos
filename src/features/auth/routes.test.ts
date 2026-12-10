import { describe, expect, it } from "vitest";
import { isAuthPath, linkErrorFrom, nextQuery, safeNext, signInPathFor, socialErrorFrom } from "@/features/auth/routes";

describe("auth routes", () => {
  it("remembers the asked-for screen and a link's error on the way to Sign in", () => {
    expect(signInPathFor("/voice", "")).toBe("/sign-in?next=%2Fvoice");
    expect(signInPathFor("/", "")).toBe("/sign-in");
    expect(signInPathFor("/", "?error=INVALID_TOKEN")).toBe("/sign-in?error=INVALID_TOKEN");
    expect(signInPathFor("/", "?error=<script>")).toBe("/sign-in");
  });

  it("returns only to screens of this app after sign-in", () => {
    expect(safeNext("?next=%2Fconversation")).toBe("/conversation");
    expect(safeNext("")).toBe("/");
    // The desktop sign-in page needs its query back after the sign-in.
    expect(safeNext(`?next=${encodeURIComponent("/desktop-sign-in?port=49152&state=abc")}`)).toBe("/desktop-sign-in?port=49152&state=abc");
    for (const hostile of ["//evil.example", "/\\evil.example", "https://evil.example/", "javascript:alert(1)", "/sign-in", "/reset-password", "/.//evil.example", "/a/..//evil.example"]) {
      expect(safeNext(`?next=${encodeURIComponent(hostile)}`), hostile).toBe("/");
    }
  });

  it("knows the auth screens and link errors", () => {
    expect(isAuthPath("/check-email")).toBe(true);
    expect(isAuthPath("/settings")).toBe(false);
    expect(linkErrorFrom("?error=INVALID_TOKEN")).toBe("INVALID_TOKEN");
    expect(linkErrorFrom("?error=nope nope")).toBeNull();
  });

  it("knows the two-step screen, a failed Google / Apple return and the next query", () => {
    expect(isAuthPath("/two-factor")).toBe(true);
    expect(socialErrorFrom("?error=oauth")).toBe(true);
    expect(socialErrorFrom("?error=oauth&error=access_denied")).toBe(true);
    expect(socialErrorFrom("?error=INVALID_TOKEN")).toBe(false);
    expect(nextQuery("?next=%2Fvoice&error=x")).toBe("?next=%2Fvoice");
    expect(nextQuery("?next=%2F%2Fevil.example")).toBe("");
  });
});
