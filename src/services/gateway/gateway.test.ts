import { describe, expect, it, vi } from "vitest";
import { createGateway, fromApiCode, gatewayError, REQUEST_TIMEOUT_MS, toApiCode } from "@/services/gateway/gateway";
import { createLiveTranslationService } from "@/services/translation/liveTranslationService";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const TOKEN_PATH = "/v1/auth/token";
const isTokenCall = (url: string) => url.endsWith(TOKEN_PATH);

/** An account JWT whose payload expires `expSeconds` after the epoch (the gateway never verifies it, only reads exp). */
function jwt(name: string, expSeconds: number): string {
  const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `${part({ alg: "EdDSA" })}.${part({ sub: name, exp: expSeconds })}.sig`;
}

describe("gateway client", () => {
  it("maps app language codes to provider codes and back", () => {
    expect(toApiCode("zh-Hans")).toBe("zh");
    expect(toApiCode("pt")).toBe("pt");
    expect(fromApiCode("zh")).toBe("zh-Hans");
  });

  it("gets the account token from /v1/auth/token with the session cookie, never from the old anonymous session", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (isTokenCall(url)) {
        expect(init?.method ?? "GET").toBe("GET");
        expect(init?.credentials).toBe("include");
        expect(init?.body).toBeUndefined();
        return json({ token: "tok1" });
      }
      return json({ ok: (init?.headers as Record<string, string>).Authorization });
    }) as unknown as typeof fetch;
    const gateway = createGateway("http://gw.test/", { fetchImpl });
    expect(await (await gateway.fetch("/v1/languages")).json()).toEqual({ ok: "Bearer tok1" });
    const urls = vi.mocked(fetchImpl).mock.calls.map(([url]) => String(url));
    expect(urls).toEqual(["http://gw.test/v1/auth/token", "http://gw.test/v1/languages"]);
    expect(urls.some((url) => url.includes("/v1/session"))).toBe(false);
  });

  it("asks for one token however many requests need it at once (single flight)", async () => {
    let tokens = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const fetchImpl = vi.fn(async (url: string) => {
      if (isTokenCall(url)) {
        tokens += 1;
        await gate;
        return json({ token: `tok${tokens}` });
      }
      return json({ ok: true });
    }) as unknown as typeof fetch;
    const gateway = createGateway("http://gw.test", { fetchImpl });
    const pending = Promise.all([gateway.fetch("/a"), gateway.fetch("/b"), gateway.token()]);
    release();
    const [, , token] = await pending;
    expect(tokens).toBe(1);
    expect(token).toBe("tok1");
  });

  it("reuses the token until shortly before its expiry, then gets a new one", async () => {
    let clock = 1_000_000_000_000;
    let tokens = 0;
    const fetchImpl = vi.fn(async (url: string) => {
      if (isTokenCall(url)) {
        tokens += 1;
        return json({ token: jwt(`t${tokens}`, Math.floor(clock / 1000) + 300) });
      }
      return json({ ok: true });
    }) as unknown as typeof fetch;
    const gateway = createGateway("http://gw.test", { fetchImpl, now: () => clock });
    await gateway.fetch("/a");
    clock += 60_000;
    await gateway.fetch("/b");
    expect(tokens).toBe(1);
    clock += 200_000; // 40 s left: inside the refresh margin
    await gateway.fetch("/c");
    expect(tokens).toBe(2);
  });

  it("refreshes once after a gateway 401 and retries the request with the new token", async () => {
    let tokens = 0;
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (isTokenCall(url)) {
        tokens += 1;
        return json({ token: `tok${tokens}` });
      }
      const auth = (init?.headers as Record<string, string>).Authorization;
      return auth === "Bearer tok1" ? json({ error: { code: "token_expired" } }, 401) : json({ ok: auth });
    }) as unknown as typeof fetch;
    const gateway = createGateway("http://gw.test", { fetchImpl });
    expect(await (await gateway.fetch("/expire")).json()).toEqual({ ok: "Bearer tok2" });
    expect(tokens).toBe(2);
  });

  it("reports the user as signed out when the token endpoint answers 401", async () => {
    const onSignedOut = vi.fn();
    const fetchImpl = vi.fn(async (url: string) =>
      isTokenCall(url) ? json({ code: "UNAUTHORIZED" }, 401) : json({ ok: true }),
    ) as unknown as typeof fetch;
    const gateway = createGateway("http://gw.test", { fetchImpl, onSignedOut });
    await expect(gateway.fetch("/v1/languages")).rejects.toMatchObject({ kind: "signed-out" });
    expect(onSignedOut).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetchImpl).mock.calls.map(([url]) => String(url))).toEqual(["http://gw.test/v1/auth/token"]);
  });

  it("signs the user out when the session ended: gateway 401, then the token endpoint 401", async () => {
    const onSignedOut = vi.fn();
    let tokenCalls = 0;
    const fetchImpl = vi.fn(async (url: string) => {
      if (isTokenCall(url)) {
        tokenCalls += 1;
        return tokenCalls === 1 ? json({ token: "tok1" }) : new Response(null, { status: 401 });
      }
      return json({ error: { code: "unauthorized" } }, 401);
    }) as unknown as typeof fetch;
    const gateway = createGateway("http://gw.test", { fetchImpl, onSignedOut });
    await expect(gateway.fetch("/v1/translate")).rejects.toMatchObject({ kind: "signed-out" });
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });

  it("keeps the token in memory only", async () => {
    const fetchImpl = vi.fn(async (url: string) => (isTokenCall(url) ? json({ token: "secret-token" }) : json({ ok: true }))) as unknown as typeof fetch;
    await createGateway("http://gw.test", { fetchImpl }).fetch("/a");
    const stored = [...Object.values({ ...localStorage }), ...Object.values({ ...sessionStorage })].join("\n");
    expect(stored).not.toContain("secret-token");
    // A new page load (new client) asks again: nothing was persisted for it to reuse.
    await createGateway("http://gw.test", { fetchImpl }).fetch("/b");
    expect(vi.mocked(fetchImpl).mock.calls.filter(([url]) => isTokenCall(String(url)))).toHaveLength(2);
  });

  it("forgets the token on invalidate (sign-out), so the next request gets a fresh one", async () => {
    let tokens = 0;
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (isTokenCall(url)) return json({ token: `tok${++tokens}` });
      return json({ ok: (init?.headers as Record<string, string>).Authorization });
    }) as unknown as typeof fetch;
    const gateway = createGateway("http://gw.test", { fetchImpl });
    await gateway.fetch("/a");
    gateway.invalidate();
    expect(await (await gateway.fetch("/b")).json()).toEqual({ ok: "Bearer tok2" });
  });

  it("never caches a token whose request was in flight when the user signed out (no token for the next user)", async () => {
    let release: (value: Response) => void = () => {};
    const fetchImpl = vi.fn(async (url: string) => {
      if (isTokenCall(url)) {
        if (vi.mocked(fetchImpl).mock.calls.filter(([u]) => isTokenCall(String(u))).length === 1) return new Promise<Response>((r) => (release = r));
        return json({ token: jwt("user-b", 4_000_000_000) });
      }
      return json({});
    }) as unknown as typeof fetch;
    const gateway = createGateway("http://gw.test", { fetchImpl });
    const pending = gateway.token(); // user A's token request is in flight
    gateway.invalidate(); // A signs out
    release(json({ token: jwt("user-a", 4_000_000_000) }));
    await expect(pending).rejects.toMatchObject({ kind: "signed-out" });
    expect(await gateway.token()).toBe(jwt("user-b", 4_000_000_000)); // B gets a fresh token, never A's
  });

  it("turns gateway errors into app errors", async () => {
    expect(await gatewayError(json({ error: { code: "busy", message: "full" } }, 503))).toMatchObject({ kind: "rate-limited", message: "full" });
    expect(await gatewayError(new Response("oops", { status: 502 }))).toMatchObject({ kind: "server" });
    // Prototype names from the server are unknown codes, not Object members.
    expect(await gatewayError(json({ error: { code: "constructor" } }, 400))).toMatchObject({ kind: "unknown" });
    expect(await gatewayError(json({ error: { code: "__proto__" } }, 503))).toMatchObject({ kind: "server" });
  });

  it("bounds the token request and reports a hung auth service as a timeout (SEC-CB1-004)", async () => {
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return Promise.reject(new DOMException("The operation timed out.", "TimeoutError"));
    }) as unknown as typeof fetch;
    await expect(createGateway("http://gw.test", { fetchImpl }).token()).rejects.toMatchObject({ kind: "timeout" });
  });

  it("times out a hung request, keeps caller cancellations, and reports network failures as app errors", async () => {
    vi.useFakeTimers();
    try {
      const hang = vi.fn((url: string, init?: RequestInit) =>
        isTokenCall(url)
          ? Promise.resolve(json({ token: "t" }))
          : new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
      ) as unknown as typeof fetch;
      const gateway = createGateway("http://gw.test", { fetchImpl: hang });
      const pending = gateway.fetch("/slow");
      const outcome = expect(pending).rejects.toMatchObject({ kind: "timeout" });
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
      await outcome;

      const controller = new AbortController();
      const cancelled = gateway.fetch("/slow", { signal: controller.signal });
      const cancelOutcome = expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
      await vi.advanceTimersByTimeAsync(10);
      controller.abort();
      await cancelOutcome;
    } finally {
      vi.useRealTimers();
    }
    const offline = vi.fn(async (url: string) => {
      if (isTokenCall(url)) return json({ token: "t" });
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    await expect(createGateway("http://gw.test", { fetchImpl: offline }).fetch("/x")).rejects.toMatchObject({ kind: "network" });
  });

  it("does not drop a token that another request has just refreshed", async () => {
    let tokens = 0;
    let firstCall = true;
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (isTokenCall(url)) return json({ token: `tok${++tokens}` });
      const auth = (init?.headers as Record<string, string>).Authorization;
      if (auth === "Bearer tok1" && firstCall) {
        firstCall = false;
        return json({ error: { code: "token_expired" } }, 401);
      }
      return json({ ok: auth });
    }) as unknown as typeof fetch;
    const gateway = createGateway("http://gw.test", { fetchImpl });
    expect(await (await gateway.fetch("/a")).json()).toEqual({ ok: "Bearer tok2" });
    expect(await (await gateway.fetch("/b")).json()).toEqual({ ok: "Bearer tok2" });
    expect(tokens).toBe(2);
  });

  it("names unsupported languages in the error kind", async () => {
    expect(await gatewayError(json({ error: { code: "unsupported_language" } }, 400))).toMatchObject({ kind: "unsupported-language" });
  });

  it("reports a non-JSON token answer as an invalid response", async () => {
    const fetchImpl = vi.fn(async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch;
    await expect(createGateway("http://gw.test", { fetchImpl }).token()).rejects.toMatchObject({ kind: "invalid-response" });
  });
});

describe("live translation adapter", () => {
  it("calls the gateway with provider codes and maps the answer", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      if (isTokenCall(url)) return json({ token: "t" });
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return json({ translation: "你好", source: null, target: "zh", numbers_verified: true, characters: 5 });
    }) as unknown as typeof fetch;
    const service = createLiveTranslationService(createGateway("http://gw.test", { fetchImpl }));
    const result = await service.translate({ text: "Hello", source: "auto", target: "zh-Hans" });
    expect(calls[0]).toEqual({ url: "http://gw.test/v1/translate", body: { text: "Hello", target: "zh" } });
    expect(result).toEqual({ text: "你好", source: "auto", target: "zh-Hans", detected: false });
  });

  it("retries once when the provider is briefly busy (503)", async () => {
    let calls = 0;
    const fetchImpl = (async (url: string) => {
      if (isTokenCall(url)) return json({ token: "t" });
      calls += 1;
      return calls === 1
        ? new Response(JSON.stringify({ error: { code: "busy" } }), { status: 503, headers: { "Retry-After": "0" } })
        : json({ translation: "Hola", source: "en", target: "es" });
    }) as unknown as typeof fetch;
    const service = createLiveTranslationService(createGateway("http://gw.test", { fetchImpl }));
    expect(await service.translate({ text: "Hello", source: "en", target: "es" })).toMatchObject({ text: "Hola" });
    expect(calls).toBe(2);
  });

  it("reports a missing gateway as unavailable", async () => {
    await expect(createLiveTranslationService(null).translate({ text: "Hi", source: "en", target: "es" })).rejects.toMatchObject({ kind: "unavailable" });
  });
});
