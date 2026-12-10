import { describe, expect, it, vi } from "vitest";
import { createLiveAuthService } from "@/services/auth/liveAuthService";
import { createMockAuthService } from "@/services/auth/mockAuthService";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

function recordingFetch(answer: (url: string, init: RequestInit) => Response = () => json({ status: true })) {
  const calls: Array<{ url: string; init: RequestInit; body: unknown }> = [];
  const fetchImpl = vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return answer(url, init);
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const header = (init: RequestInit, name: string) => (init.headers as Record<string, string> | undefined)?.[name];

describe("live auth service", () => {
  it("signs up with the session cookie, no captcha header and a return address of /", async () => {
    const { calls, fetchImpl } = recordingFetch();
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    await auth.signUp({ name: "Ada", email: "ada@example.com", password: "long-enough-1" });
    expect(calls[0].url).toBe("https://app.test/v1/auth/sign-up/email");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.credentials).toBe("include");
    expect(header(calls[0].init, "x-captcha-response")).toBeUndefined();
    expect(calls[0].body).toEqual({ name: "Ada", email: "ada@example.com", password: "long-enough-1", callbackURL: "/" });
  });

  it("sends the other account requests to the documented endpoints", async () => {
    const { calls, fetchImpl } = recordingFetch();
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    await auth.signIn({ email: "ada@example.com", password: "pw" });
    await auth.sendVerificationEmail("ada@example.com");
    await auth.requestPasswordReset("ada@example.com");
    await auth.resetPassword("new-password-1", "reset-token");
    await auth.signOut();
    await auth.deleteUser("pw");
    expect(calls.map((c) => [c.url.replace("https://app.test", ""), c.body])).toEqual([
      ["/v1/auth/sign-in/email", { email: "ada@example.com", password: "pw" }],
      ["/v1/auth/send-verification-email", { email: "ada@example.com", callbackURL: "/" }],
      ["/v1/auth/request-password-reset", { email: "ada@example.com", redirectTo: "/reset-password" }],
      ["/v1/auth/reset-password", { newPassword: "new-password-1", token: "reset-token" }],
      ["/v1/auth/sign-out", {}],
      ["/v1/auth/delete-user", { password: "pw" }],
    ]);
    expect(calls.every((c) => c.init.method === "POST" && c.init.credentials === "include")).toBe(true);
    expect(calls.filter((c) => header(c.init, "x-captcha-response") !== undefined)).toEqual([]);
  });

  it("reads the session: null when signed out, the user when signed in", async () => {
    const user = { id: "u1", name: "Ada", email: "ada@example.com", emailVerified: true, image: null };
    let body: unknown = null;
    const { calls, fetchImpl } = recordingFetch(() => json(body));
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    expect(await auth.getSession()).toBeNull();
    body = { session: { id: "s1", expiresAt: "2027-01-01" }, user };
    expect(await auth.getSession()).toEqual({ id: "u1", name: "Ada", email: "ada@example.com", emailVerified: true, twoFactorEnabled: false });
    expect(calls[0].url).toBe("https://app.test/v1/auth/get-session");
    expect(calls[0].init.credentials).toBe("include");
  });

  it("rejects a session answer of the wrong shape", async () => {
    const { fetchImpl } = recordingFetch(() => json({ user: { id: 5 } }));
    await expect(createLiveAuthService("https://app.test", fetchImpl).getSession()).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("has no client-config call: the auth service no longer serves it", () => {
    expect("clientConfig" in createLiveAuthService("https://app.test")).toBe(false);
    expect("clientConfig" in createMockAuthService({ latencyMs: 0, storage: null })).toBe(false);
  });

  it("keeps the server's error code and the wait it asks for", async () => {
    const { fetchImpl } = recordingFetch((url) =>
      url.endsWith("/sign-in/email")
        ? json({ code: "EMAIL_NOT_VERIFIED", message: "Email not verified" }, 403)
        : json({ message: "Too many requests" }, 429, { "Retry-After": "42" }),
    );
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    await expect(auth.signIn({ email: "a@b.co", password: "x" })).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED", status: 403 });
    await expect(auth.requestPasswordReset("a@b.co")).rejects.toMatchObject({ kind: "rate-limited", retryAfterSeconds: 42 });
  });

  it("changes the password and manages devices at the documented endpoints", async () => {
    const { calls, fetchImpl } = recordingFetch((url) =>
      url.endsWith("/change-password") ? json({ token: null, user: { id: "u1", name: "Ada", email: "a@b.co", emailVerified: true } }) : json({ status: true }),
    );
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    await auth.changePassword("old-password-1", "new-password-1");
    await auth.revokeDevice("s2");
    await auth.revokeOtherSessions();
    await auth.revokeSessions();
    expect(calls.map((c) => [c.url.replace("https://app.test", ""), c.init.method, c.body])).toEqual([
      ["/v1/auth/change-password", "POST", { currentPassword: "old-password-1", newPassword: "new-password-1" }],
      ["/v1/auth/devices/revoke", "POST", { id: "s2" }],
      ["/v1/auth/revoke-other-sessions", "POST", {}],
      ["/v1/auth/revoke-sessions", "POST", {}],
    ]);
    expect(calls.every((c) => c.init.credentials === "include")).toBe(true);
  });

  it("lists the signed-in devices", async () => {
    const device = {
      id: "s1",
      current: true,
      createdAt: "2026-12-01T10:00:00.000Z",
      lastActiveAt: "2026-12-10T09:00:00.000Z",
      expiresAt: "2026-12-17T09:00:00.000Z",
      userAgent: null,
    };
    const other = { ...device, id: "s2", current: false, userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:135.0) Gecko/20100101 Firefox/135.0" };
    const { calls, fetchImpl } = recordingFetch(() => json({ devices: [device, other] }));
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    expect(await auth.listDevices()).toEqual([device, other]);
    expect(calls[0].url).toBe("https://app.test/v1/auth/devices");
    expect(calls[0].init.method ?? "GET").toBe("GET");
    expect(calls[0].init.credentials).toBe("include");
  });

  it("rejects a device list of the wrong shape", async () => {
    const { fetchImpl } = recordingFetch(() => json({ devices: [{ id: "s1", current: "yes" }] }));
    await expect(createLiveAuthService("https://app.test", fetchImpl).listDevices()).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("keeps the password-policy, device and lockout codes", async () => {
    const { fetchImpl } = recordingFetch((url) => {
      if (url.endsWith("/change-password")) return json({ code: "PASSWORD_TOO_COMMON", message: "x" }, 400);
      if (url.endsWith("/devices/revoke")) return json({ code: "DEVICE_NOT_FOUND", message: "x" }, 404);
      if (url.endsWith("/devices")) return json({ message: "Unauthorized" }, 401);
      return json({ code: "TOO_MANY_ATTEMPTS", message: "x" }, 429, { "Retry-After": "900" });
    });
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    await expect(auth.changePassword("a", "b")).rejects.toMatchObject({ code: "PASSWORD_TOO_COMMON", status: 400 });
    await expect(auth.revokeDevice("gone")).rejects.toMatchObject({ code: "DEVICE_NOT_FOUND", status: 404 });
    await expect(auth.listDevices()).rejects.toMatchObject({ status: 401 });
    await expect(auth.signIn({ email: "a@b.co", password: "x" })).rejects.toMatchObject({
      kind: "rate-limited",
      code: "TOO_MANY_ATTEMPTS",
      retryAfterSeconds: 900,
    });
  });

  it("reads a session answer that carries no session token", async () => {
    const { fetchImpl } = recordingFetch(() =>
      json({ session: { id: "s1", expiresAt: "2027-01-01" }, user: { id: "u1", name: "Ada", email: "a@b.co", emailVerified: true } }),
    );
    expect(await createLiveAuthService("https://app.test", fetchImpl).getSession()).toMatchObject({ id: "u1" });
  });

  it("fails closed without a configured address", async () => {
    await expect(createLiveAuthService(null).getSession()).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("trades the desktop app's one-time code for a session cookie, like any web request", async () => {
    const { calls, fetchImpl } = recordingFetch(() => json({ user: { id: "u1", name: "Ada", email: "a@b.co", emailVerified: true } }));
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    await auth.exchangeDesktopCode?.("one-time-code", "v".repeat(64));
    expect(calls[0].url).toBe("https://app.test/v1/auth/desktop/exchange");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.credentials).toBe("include");
    expect(header(calls[0].init, "Authorization")).toBeUndefined();
    expect(calls[0].body).toEqual({ code: "one-time-code", verifier: "v".repeat(64) });
  });

  it("hands this browser's session to the desktop app and returns its callback address", async () => {
    const redirect = "http://127.0.0.1:49152/callback?code=abc&state=s";
    const { calls, fetchImpl } = recordingFetch(() => json({ redirect }));
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    const request = { challenge: "c".repeat(43), state: "s".repeat(16), port: 49152 };
    expect(await auth.desktopHandoff(request)).toBe(redirect);
    expect(calls[0].url).toBe("https://app.test/v1/auth/desktop/handoff");
    expect(calls[0].init.credentials).toBe("include");
    expect(calls[0].body).toEqual(request);

    const odd = createLiveAuthService("https://app.test", recordingFetch(() => json({ redirect: 42 })).fetchImpl);
    await expect(odd.desktopHandoff(request)).rejects.toMatchObject({ kind: "invalid-response" });
  });
});

describe("demo auth service", () => {
  const account = { name: "Ada", email: "ada@example.com", password: "long-enough-1" };

  it("walks the sign-up, verify, sign-out, sign-in and delete journey", async () => {
    const auth = createMockAuthService({ latencyMs: 0, storage: null });
    await auth.signUp(account);
    await expect(auth.signUp(account)).rejects.toMatchObject({ code: "USER_ALREADY_EXISTS", status: 422 });
    await expect(auth.signIn(account)).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED", status: 403 });
    expect(await auth.getSession()).toBeNull();

    await auth.demoVerifyEmail?.(account.email);
    expect(await auth.getSession()).toMatchObject({ name: "Ada", email: "ada@example.com", emailVerified: true });

    await auth.signOut();
    expect(await auth.getSession()).toBeNull();
    await expect(auth.signIn({ ...account, password: "wrong-password" })).rejects.toMatchObject({ code: "INVALID_EMAIL_OR_PASSWORD", status: 401 });
    await auth.signIn({ ...account, email: "ADA@example.com" });
    expect(await auth.getSession()).not.toBeNull();

    await expect(auth.deleteUser("wrong-password")).rejects.toMatchObject({ code: "INVALID_PASSWORD" });
    await auth.deleteUser(account.password);
    expect(await auth.getSession()).toBeNull();
    await expect(auth.signIn(account)).rejects.toMatchObject({ code: "INVALID_EMAIL_OR_PASSWORD" });
  });

  it("enforces the password length rules like the server", async () => {
    const auth = createMockAuthService({ latencyMs: 0, storage: null });
    await expect(auth.signUp({ ...account, password: "short" })).rejects.toMatchObject({ code: "PASSWORD_TOO_SHORT", status: 400 });
    await expect(auth.signUp({ ...account, password: "x".repeat(129) })).rejects.toMatchObject({ code: "PASSWORD_TOO_LONG" });
  });

  it("keeps only the signed-in user (never a password) in tab storage", async () => {
    const auth = createMockAuthService({ latencyMs: 0, storage: sessionStorage });
    await auth.signUp(account);
    await auth.demoVerifyEmail?.(account.email);
    expect(Object.values({ ...sessionStorage }).join("\n")).not.toContain(account.password);
    // A reload in the same tab keeps the demo session.
    expect(await createMockAuthService({ latencyMs: 0, storage: sessionStorage }).getSession()).toMatchObject({ email: account.email });
  });

  const signedIn = () => createMockAuthService({ latencyMs: 0, storage: null, account: { ...account, signedIn: true } });

  it("changes the password only with the right current password, and signs the other devices out", async () => {
    const auth = signedIn();
    expect((await auth.listDevices()).filter((d) => !d.current).length).toBeGreaterThan(0);
    await expect(auth.changePassword("wrong-password", "brand-new-pass-1")).rejects.toMatchObject({ code: "INVALID_PASSWORD", status: 400 });
    await expect(auth.changePassword(account.password, "short")).rejects.toMatchObject({ code: "PASSWORD_TOO_SHORT" });
    await auth.changePassword(account.password, "brand-new-pass-1");
    const devices = await auth.listDevices();
    expect(devices).toHaveLength(1);
    expect(devices[0].current).toBe(true);
    expect(await auth.getSession()).not.toBeNull();
    await auth.signOut();
    await expect(auth.signIn(account)).rejects.toMatchObject({ code: "INVALID_EMAIL_OR_PASSWORD" });
    await auth.signIn({ ...account, password: "brand-new-pass-1" });
  });

  it("refuses common passwords and passwords that contain the name or email", async () => {
    const auth = signedIn();
    await expect(auth.signUp({ name: "Bob", email: "bob@example.com", password: "password123" })).rejects.toMatchObject({
      code: "PASSWORD_TOO_COMMON",
      status: 400,
    });
    await expect(auth.signUp({ name: "Bob", email: "robert@example.com", password: "my-robert-secret" })).rejects.toMatchObject({
      code: "PASSWORD_CONTAINS_EMAIL",
    });
    await expect(auth.signUp({ name: "Bobby Tables", email: "x1@example.com", password: "xx-bobby tables-xx" })).rejects.toMatchObject({
      code: "PASSWORD_CONTAINS_EMAIL",
    });
    await expect(auth.resetPassword("1234567890", "reset-token")).rejects.toMatchObject({ code: "PASSWORD_TOO_COMMON" });
    await expect(auth.changePassword(account.password, "ADA-is-my-name-1")).rejects.toMatchObject({ code: "PASSWORD_CONTAINS_EMAIL" });
  });

  it("locks sign-in for an email after 5 failures in 15 minutes, also for addresses without an account", async () => {
    let now = Date.parse("2026-12-10T10:00:00Z");
    const auth = createMockAuthService({ latencyMs: 0, storage: null, account, now: () => now });
    for (let i = 0; i < 5; i++) {
      await expect(auth.signIn({ ...account, password: "wrong-password" })).rejects.toMatchObject({ code: "INVALID_EMAIL_OR_PASSWORD" });
    }
    await expect(auth.signIn(account)).rejects.toMatchObject({ kind: "rate-limited", status: 429, code: "TOO_MANY_ATTEMPTS", retryAfterSeconds: 900 });
    now += 10 * 60_000;
    await expect(auth.signIn(account)).rejects.toMatchObject({ code: "TOO_MANY_ATTEMPTS", retryAfterSeconds: 300 });
    now += 5 * 60_000;
    await auth.signIn(account);

    for (let i = 0; i < 5; i++) {
      await expect(auth.signIn({ email: "nobody@example.com", password: "x" })).rejects.toMatchObject({ code: "INVALID_EMAIL_OR_PASSWORD" });
    }
    await expect(auth.signIn({ email: "NOBODY@example.com", password: "x" })).rejects.toMatchObject({ code: "TOO_MANY_ATTEMPTS" });
  });

  it("lists, revokes and signs out devices", async () => {
    const auth = signedIn();
    const devices = await auth.listDevices();
    expect(devices.filter((d) => d.current)).toHaveLength(1);
    const others = devices.filter((d) => !d.current);
    expect(others.length).toBeGreaterThanOrEqual(2);
    // newest activity first
    expect(devices.map((d) => d.lastActiveAt)).toEqual(devices.map((d) => d.lastActiveAt).sort().reverse());

    await auth.revokeDevice(others[0].id);
    expect((await auth.listDevices()).map((d) => d.id)).not.toContain(others[0].id);
    await expect(auth.revokeDevice(others[0].id)).rejects.toMatchObject({ code: "DEVICE_NOT_FOUND", status: 404 });

    await auth.revokeOtherSessions();
    expect((await auth.listDevices()).every((d) => d.current)).toBe(true);

    await auth.revokeSessions();
    expect(await auth.getSession()).toBeNull();
    await expect(auth.listDevices()).rejects.toMatchObject({ status: 401 });
  });

  it("hands a signed-in session to the desktop app's loopback address, never a signed-out one", async () => {
    const request = { challenge: "c".repeat(43), state: "state-0123456789", port: 49152 };
    const redirect = new URL(await signedIn().desktopHandoff(request));
    expect(`${redirect.origin}${redirect.pathname}`).toBe("http://127.0.0.1:49152/callback");
    expect(redirect.searchParams.get("state")).toBe(request.state);
    expect(redirect.searchParams.get("code")).toBeTruthy();
    const signedOut = createMockAuthService({ latencyMs: 0, storage: null });
    await expect(signedOut.desktopHandoff(request)).rejects.toMatchObject({ status: 401 });
  });

  it("signs this browser out when its own device is revoked", async () => {
    const auth = signedIn();
    const current = (await auth.listDevices()).find((d) => d.current);
    await auth.revokeDevice(current?.id ?? "");
    expect(await auth.getSession()).toBeNull();
  });
});
