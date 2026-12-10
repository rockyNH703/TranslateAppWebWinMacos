import { describe, expect, it, vi } from "vitest";
import { createLiveAuthService } from "@/services/auth/liveAuthService";
import { createMockAuthService, DEMO_TOTP_CODE, DEMO_PROVIDERS_KEY } from "@/services/auth/mockAuthService";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function recordingFetch(answer: (url: string) => Response) {
  const calls: Array<{ path: string; method: string; credentials?: RequestCredentials; body: unknown }> = [];
  const fetchImpl = vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({
      path: url.replace("https://app.test/v1/auth", ""),
      method: init.method ?? "GET",
      credentials: init.credentials,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    return answer(url);
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const USER = { id: "u1", name: "Ada", email: "ada@example.com", emailVerified: true };
const TOTP_URI = "otpauth://totp/Verba:ada%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Verba";
const CODES = Array.from({ length: 10 }, (_, i) => `code${i}-abcde`);

describe("live auth service: two-step verification", () => {
  it("tells a plain sign-in from one that needs a second step", async () => {
    let body: unknown = { token: "t", user: USER };
    const { fetchImpl } = recordingFetch(() => json(body));
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    expect(await auth.signIn({ email: "ada@example.com", password: "pw" })).toEqual({ twoFactorRedirect: false });
    body = { twoFactorRedirect: true, twoFactorMethods: ["totp"] };
    expect(await auth.signIn({ email: "ada@example.com", password: "pw" })).toEqual({ twoFactorRedirect: true, methods: ["totp"] });
  });

  it("reads twoFactorEnabled from the session", async () => {
    const { fetchImpl } = recordingFetch(() => json({ session: { id: "s1" }, user: { ...USER, twoFactorEnabled: true } }));
    expect(await createLiveAuthService("https://app.test", fetchImpl).getSession()).toEqual({ ...USER, twoFactorEnabled: true });
  });

  it("sends the two-factor requests to the documented endpoints", async () => {
    const { calls, fetchImpl } = recordingFetch((url) => {
      if (url.endsWith("/two-factor/enable")) return json({ totpURI: TOTP_URI, backupCodes: CODES });
      if (url.endsWith("/generate-backup-codes")) return json({ status: true, backupCodes: CODES });
      if (url.includes("/verify-")) return json({ token: "t", user: USER });
      return json({ status: true });
    });
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    expect(await auth.enableTwoFactor("pw")).toEqual({ totpURI: TOTP_URI, backupCodes: CODES });
    await auth.enableTwoFactor();
    await auth.verifyTotp("123456");
    await auth.verifyTotp("654321", true);
    await auth.verifyBackupCode("abcde-12345", false);
    expect(await auth.generateBackupCodes("pw")).toEqual(CODES);
    await auth.disableTwoFactor("pw");
    await auth.disableTwoFactor();
    expect(calls.map((c) => [c.path, c.method, c.body])).toEqual([
      ["/two-factor/enable", "POST", { password: "pw" }],
      ["/two-factor/enable", "POST", {}],
      ["/two-factor/verify-totp", "POST", { code: "123456" }],
      ["/two-factor/verify-totp", "POST", { code: "654321", trustDevice: true }],
      ["/two-factor/verify-backup-code", "POST", { code: "abcde-12345", trustDevice: false }],
      ["/two-factor/generate-backup-codes", "POST", { password: "pw" }],
      ["/two-factor/disable", "POST", { password: "pw" }],
      ["/two-factor/disable", "POST", {}],
    ]);
    expect(calls.every((c) => c.credentials === "include")).toBe(true);
  });

  it("rejects a setup answer without an otpauth address or ten codes' worth of strings", async () => {
    const { fetchImpl } = recordingFetch(() => json({ totpURI: "https://evil.test", backupCodes: CODES }));
    await expect(createLiveAuthService("https://app.test", fetchImpl).enableTwoFactor("pw")).rejects.toMatchObject({ kind: "invalid-response" });
    const second = recordingFetch(() => json({ totpURI: TOTP_URI, backupCodes: [1, 2] }));
    await expect(createLiveAuthService("https://app.test", second.fetchImpl).enableTwoFactor("pw")).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("keeps the two-factor error codes", async () => {
    const { fetchImpl } = recordingFetch((url) => {
      if (url.endsWith("/verify-totp")) return json({ code: "INVALID_CODE", message: "x" }, 401);
      if (url.endsWith("/verify-backup-code")) return json({ code: "INVALID_TWO_FACTOR_COOKIE", message: "x" }, 401);
      return json({ code: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE", message: "x" }, 429);
    });
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    await expect(auth.verifyTotp("000000", false)).rejects.toMatchObject({ code: "INVALID_CODE", status: 401 });
    await expect(auth.verifyBackupCode("x", false)).rejects.toMatchObject({ code: "INVALID_TWO_FACTOR_COOKIE" });
    await expect(auth.disableTwoFactor("pw")).rejects.toMatchObject({ code: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE", kind: "rate-limited" });
  });
});

describe("live auth service: Google and Apple", () => {
  it("reads the providers, treating anything but true as off", async () => {
    const { calls, fetchImpl } = recordingFetch(() => json({ google: true, apple: "yes" }));
    expect(await createLiveAuthService("https://app.test", fetchImpl).getProviders()).toEqual({ google: true, apple: false });
    expect(calls[0]).toMatchObject({ path: "/providers", method: "GET", credentials: "include" });
  });

  it("starts a social sign-in with the return addresses and hands back the provider's address", async () => {
    const { calls, fetchImpl } = recordingFetch(() => json({ url: "https://accounts.google.com/o/oauth2/auth?x=1", redirect: true }));
    const url = await createLiveAuthService("https://app.test", fetchImpl).signInSocial("google", "/conversation");
    expect(url).toBe("https://accounts.google.com/o/oauth2/auth?x=1");
    expect(calls[0]).toMatchObject({
      path: "/sign-in/social",
      method: "POST",
      body: { provider: "google", callbackURL: "/conversation", errorCallbackURL: "/sign-in?error=oauth", newUserCallbackURL: "/conversation" },
    });
  });

  it("refuses a social answer whose address is not http(s)", async () => {
    const { fetchImpl } = recordingFetch(() => json({ url: "javascript:alert(1)", redirect: true }));
    await expect(createLiveAuthService("https://app.test", fetchImpl).signInSocial("apple", "/")).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("lists the sign-in methods and deletes a passwordless account with an empty body", async () => {
    const { calls, fetchImpl } = recordingFetch((url) =>
      url.endsWith("/list-accounts") ? json([{ id: "a1", providerId: "credential" }, { id: "a2", providerId: "google" }]) : json({ success: true }),
    );
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    expect(await auth.listAccounts()).toEqual([{ providerId: "credential" }, { providerId: "google" }]);
    await auth.deleteUser();
    expect(calls.map((c) => [c.path, c.method, c.body])).toEqual([
      ["/list-accounts", "GET", undefined],
      ["/delete-user", "POST", {}],
    ]);
  });
});

describe("demo auth service: two-step verification", () => {
  const account = { name: "Ada", email: "ada@example.com", password: "long-enough-1" };
  const signedIn = (now?: () => number) => createMockAuthService({ latencyMs: 0, storage: null, account: { ...account, signedIn: true }, now });

  it("turns on only after a code is confirmed, then asks for a code at sign-in", async () => {
    const auth = signedIn();
    await expect(auth.enableTwoFactor("wrong-password")).rejects.toMatchObject({ code: "INVALID_PASSWORD" });
    const setup = await auth.enableTwoFactor(account.password);
    expect(setup.totpURI).toMatch(/^otpauth:\/\/totp\/Verba:ada%40example\.com\?secret=[A-Z2-7]{32}&issuer=Verba/);
    expect(setup.backupCodes).toHaveLength(10);
    expect(new Set(setup.backupCodes).size).toBe(10);
    expect(await auth.getSession()).toMatchObject({ twoFactorEnabled: false });

    await expect(auth.verifyTotp("000000")).rejects.toMatchObject({ code: "INVALID_CODE" });
    await auth.verifyTotp(DEMO_TOTP_CODE);
    expect(await auth.getSession()).toMatchObject({ twoFactorEnabled: true });

    await auth.signOut();
    expect(await auth.signIn(account)).toEqual({ twoFactorRedirect: true, methods: ["totp"] });
    expect(await auth.getSession()).toBeNull();
    await auth.verifyTotp(DEMO_TOTP_CODE, true);
    expect(await auth.getSession()).toMatchObject({ email: account.email, twoFactorEnabled: true });
  });

  it("accepts each backup code once", async () => {
    const auth = signedIn();
    const { backupCodes } = await auth.enableTwoFactor(account.password);
    await auth.verifyTotp(DEMO_TOTP_CODE);
    await auth.signOut();
    await auth.signIn(account);
    await expect(auth.verifyBackupCode("not-a-code", false)).rejects.toMatchObject({ code: "INVALID_BACKUP_CODE" });
    await auth.verifyBackupCode(backupCodes[0], false);
    await auth.signOut();
    await auth.signIn(account);
    await expect(auth.verifyBackupCode(backupCodes[0], false)).rejects.toMatchObject({ code: "INVALID_BACKUP_CODE" });
    await auth.verifyBackupCode(backupCodes[1], false);
  });

  it("new backup codes replace the old ones; turning off needs the password", async () => {
    const auth = signedIn();
    const { backupCodes: old } = await auth.enableTwoFactor(account.password);
    await auth.verifyTotp(DEMO_TOTP_CODE);
    await expect(auth.generateBackupCodes("wrong-password")).rejects.toMatchObject({ code: "INVALID_PASSWORD" });
    const fresh = await auth.generateBackupCodes(account.password);
    expect(fresh).toHaveLength(10);
    expect(fresh.some((code) => old.includes(code))).toBe(false);
    await auth.signOut();
    await auth.signIn(account);
    await expect(auth.verifyBackupCode(old[0], false)).rejects.toMatchObject({ code: "INVALID_BACKUP_CODE" });
    await auth.verifyBackupCode(fresh[0], false);

    await expect(auth.disableTwoFactor("wrong-password")).rejects.toMatchObject({ code: "INVALID_PASSWORD" });
    await auth.disableTwoFactor(account.password);
    expect(await auth.getSession()).toMatchObject({ twoFactorEnabled: false });
    await auth.signOut();
    expect(await auth.signIn(account)).toEqual({ twoFactorRedirect: false });
  });

  it("closes the second step after 10 minutes and after 5 wrong codes", async () => {
    let now = Date.parse("2026-12-10T10:00:00Z");
    const auth = signedIn(() => now);
    await auth.enableTwoFactor(account.password);
    await auth.verifyTotp(DEMO_TOTP_CODE);
    await auth.signOut();

    await auth.signIn(account);
    now += 11 * 60_000;
    await expect(auth.verifyTotp(DEMO_TOTP_CODE, false)).rejects.toMatchObject({ code: "INVALID_TWO_FACTOR_COOKIE", status: 401 });

    await auth.signIn(account);
    for (let i = 0; i < 5; i++) await expect(auth.verifyTotp("000000", false)).rejects.toMatchObject({ code: "INVALID_CODE" });
    await expect(auth.verifyTotp(DEMO_TOTP_CODE, false)).rejects.toMatchObject({ code: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE", status: 429 });
    await expect(auth.verifyTotp(DEMO_TOTP_CODE, false)).rejects.toMatchObject({ code: "INVALID_TWO_FACTOR_COOKIE" });
  });

  it("has no second step to answer without a sign-in", async () => {
    const auth = createMockAuthService({ latencyMs: 0, storage: null });
    await expect(auth.verifyTotp(DEMO_TOTP_CODE, false)).rejects.toMatchObject({ code: "INVALID_TWO_FACTOR_COOKIE" });
  });
});

describe("demo auth service: Google and Apple", () => {
  it("offers no providers by default, and the ones the tab turned on", async () => {
    expect(await createMockAuthService({ latencyMs: 0, storage: null }).getProviders()).toEqual({ google: false, apple: false });
    sessionStorage.setItem(DEMO_PROVIDERS_KEY, "google,apple");
    try {
      expect(await createMockAuthService({ latencyMs: 0, storage: sessionStorage }).getProviders()).toEqual({ google: true, apple: true });
    } finally {
      sessionStorage.clear();
    }
  });

  it("refuses a provider that is off, and signs in with one that is on", async () => {
    const off = createMockAuthService({ latencyMs: 0, storage: null });
    await expect(off.signInSocial("google", "/")).rejects.toMatchObject({ status: 404 });
    const auth = createMockAuthService({ latencyMs: 0, storage: null, providers: { google: true, apple: false } });
    expect(await auth.signInSocial("google", "/settings")).toBe("/settings");
    expect(await auth.getSession()).toMatchObject({ email: "google.user@example.com" });
    expect(await auth.listAccounts()).toEqual([{ providerId: "google" }]);
  });

  it("lists the password as a sign-in method for a password account", async () => {
    const auth = createMockAuthService({ latencyMs: 0, storage: null, account: { name: "Ada", email: "ada@example.com", password: "long-enough-1", signedIn: true } });
    expect(await auth.listAccounts()).toEqual([{ providerId: "credential" }]);
  });

  it("deletes a passwordless account only within 24 hours of signing in", async () => {
    let now = Date.parse("2026-12-10T10:00:00Z");
    const auth = createMockAuthService({ latencyMs: 0, storage: null, providers: { google: false, apple: true }, now: () => now });
    await auth.signInSocial("apple", "/");
    now += 25 * 60 * 60_000;
    await expect(auth.deleteUser()).rejects.toMatchObject({ code: "SESSION_EXPIRED", status: 403 });
    await auth.signOut();
    await auth.signInSocial("apple", "/");
    await auth.deleteUser();
    expect(await auth.getSession()).toBeNull();
  });
});
