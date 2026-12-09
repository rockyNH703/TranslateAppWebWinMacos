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
  it("signs up with the captcha header, the session cookie and a return address of /", async () => {
    const { calls, fetchImpl } = recordingFetch();
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    await auth.signUp({ name: "Ada", email: "ada@example.com", password: "long-enough-1" }, "captcha-token");
    expect(calls[0].url).toBe("https://app.test/v1/auth/sign-up/email");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.credentials).toBe("include");
    expect(header(calls[0].init, "x-captcha-response")).toBe("captcha-token");
    expect(calls[0].body).toEqual({ name: "Ada", email: "ada@example.com", password: "long-enough-1", callbackURL: "/" });
  });

  it("sends the other account requests to the documented endpoints", async () => {
    const { calls, fetchImpl } = recordingFetch();
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    await auth.signIn({ email: "ada@example.com", password: "pw" }, "c1");
    await auth.sendVerificationEmail("ada@example.com", "c3");
    await auth.requestPasswordReset("ada@example.com", "c2");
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
    expect(header(calls[0].init, "x-captcha-response")).toBe("c1");
    expect(header(calls[1].init, "x-captcha-response")).toBe("c3");
    expect(header(calls[2].init, "x-captcha-response")).toBe("c2");
    expect(header(calls[3].init, "x-captcha-response")).toBeUndefined();
  });

  it("reads the session: null when signed out, the user when signed in", async () => {
    const user = { id: "u1", name: "Ada", email: "ada@example.com", emailVerified: true, image: null };
    let body: unknown = null;
    const { calls, fetchImpl } = recordingFetch(() => json(body));
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    expect(await auth.getSession()).toBeNull();
    body = { session: { id: "s1", expiresAt: "2027-01-01" }, user };
    expect(await auth.getSession()).toEqual({ id: "u1", name: "Ada", email: "ada@example.com", emailVerified: true });
    expect(calls[0].url).toBe("https://app.test/v1/auth/get-session");
    expect(calls[0].init.credentials).toBe("include");
  });

  it("rejects a session answer of the wrong shape", async () => {
    const { fetchImpl } = recordingFetch(() => json({ user: { id: 5 } }));
    await expect(createLiveAuthService("https://app.test", fetchImpl).getSession()).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("reads the Turnstile site key", async () => {
    const { calls, fetchImpl } = recordingFetch(() => json({ turnstileSiteKey: "0x4AAA" }));
    expect(await createLiveAuthService("https://app.test", fetchImpl).clientConfig()).toEqual({ turnstileSiteKey: "0x4AAA" });
    expect(calls[0].url).toBe("https://app.test/v1/auth/client-config");
  });

  it("keeps the server's error code and the wait it asks for", async () => {
    const { fetchImpl } = recordingFetch((url) =>
      url.endsWith("/sign-in/email")
        ? json({ code: "EMAIL_NOT_VERIFIED", message: "Email not verified" }, 403)
        : json({ message: "Too many requests" }, 429, { "Retry-After": "42" }),
    );
    const auth = createLiveAuthService("https://app.test", fetchImpl);
    await expect(auth.signIn({ email: "a@b.co", password: "x" }, "")).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED", status: 403 });
    await expect(auth.requestPasswordReset("a@b.co", "")).rejects.toMatchObject({ kind: "rate-limited", retryAfterSeconds: 42 });
  });

  it("fails closed without a configured address", async () => {
    await expect(createLiveAuthService(null).getSession()).rejects.toMatchObject({ kind: "unavailable" });
  });
});

describe("demo auth service", () => {
  const account = { name: "Ada", email: "ada@example.com", password: "long-enough-1" };

  it("walks the sign-up, verify, sign-out, sign-in and delete journey", async () => {
    const auth = createMockAuthService({ latencyMs: 0, storage: null });
    await auth.signUp(account, "");
    await expect(auth.signUp(account, "")).rejects.toMatchObject({ code: "USER_ALREADY_EXISTS", status: 422 });
    await expect(auth.signIn(account, "")).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED", status: 403 });
    expect(await auth.getSession()).toBeNull();

    await auth.demoVerifyEmail?.(account.email);
    expect(await auth.getSession()).toMatchObject({ name: "Ada", email: "ada@example.com", emailVerified: true });

    await auth.signOut();
    expect(await auth.getSession()).toBeNull();
    await expect(auth.signIn({ ...account, password: "wrong-password" }, "")).rejects.toMatchObject({ code: "INVALID_EMAIL_OR_PASSWORD", status: 401 });
    await auth.signIn({ ...account, email: "ADA@example.com" }, "");
    expect(await auth.getSession()).not.toBeNull();

    await expect(auth.deleteUser("wrong-password")).rejects.toMatchObject({ code: "INVALID_PASSWORD" });
    await auth.deleteUser(account.password);
    expect(await auth.getSession()).toBeNull();
    await expect(auth.signIn(account, "")).rejects.toMatchObject({ code: "INVALID_EMAIL_OR_PASSWORD" });
  });

  it("enforces the password length rules like the server", async () => {
    const auth = createMockAuthService({ latencyMs: 0, storage: null });
    await expect(auth.signUp({ ...account, password: "short" }, "")).rejects.toMatchObject({ code: "PASSWORD_TOO_SHORT", status: 400 });
    await expect(auth.signUp({ ...account, password: "x".repeat(129) }, "")).rejects.toMatchObject({ code: "PASSWORD_TOO_LONG" });
  });

  it("needs no captcha and keeps only the signed-in user (never a password) in tab storage", async () => {
    const auth = createMockAuthService({ latencyMs: 0, storage: sessionStorage });
    expect(await auth.clientConfig()).toEqual({ turnstileSiteKey: "" });
    await auth.signUp(account, "");
    await auth.demoVerifyEmail?.(account.email);
    expect(Object.values({ ...sessionStorage }).join("\n")).not.toContain(account.password);
    // A reload in the same tab keeps the demo session.
    expect(await createMockAuthService({ latencyMs: 0, storage: sessionStorage }).getSession()).toMatchObject({ email: account.email });
  });
});
