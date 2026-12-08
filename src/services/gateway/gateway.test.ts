import { beforeEach, describe, expect, it, vi } from "vitest";
import { createGateway, fromApiCode, gatewayError, REQUEST_TIMEOUT_MS, toApiCode } from "@/services/gateway/gateway";

beforeEach(() => sessionStorage.clear());
import { createLiveTranslationService } from "@/services/translation/liveTranslationService";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("gateway client", () => {
  it("maps app language codes to provider codes and back", () => {
    expect(toApiCode("zh-Hans")).toBe("zh");
    expect(toApiCode("pt")).toBe("pt");
    expect(fromApiCode("zh")).toBe("zh-Hans");
  });

  it("gets a session once, reuses it, and refreshes once after a 401", async () => {
    let sessions = 0;
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/v1/session")) {
        sessions += 1;
        expect(JSON.parse(String(init?.body))).toMatchObject({ platform: "web" });
        return json({ token: `tok${sessions}`, expires_in: 900 }, 201);
      }
      const auth = (init?.headers as Record<string, string>).Authorization;
      return auth === "Bearer tok1" && sessions === 1 && url.endsWith("/expire") ? json({ error: { code: "token_expired" } }, 401) : json({ ok: auth });
    }) as unknown as typeof fetch;
    const gateway = createGateway("http://gw.test/", fetchImpl);
    expect(await (await gateway.fetch("/a")).json()).toEqual({ ok: "Bearer tok1" });
    expect(await (await gateway.fetch("/b")).json()).toEqual({ ok: "Bearer tok1" });
    expect(sessions).toBe(1);
    expect(await (await gateway.fetch("/expire")).json()).toEqual({ ok: "Bearer tok2" });
    expect(sessions).toBe(2);
    expect(gateway.wsUrl("/v1/asr/realtime")).toBe("ws://gw.test/v1/asr/realtime");
  });

  it("turns gateway errors into app errors", async () => {
    expect(await gatewayError(json({ error: { code: "busy", message: "full" } }, 503))).toMatchObject({ kind: "rate-limited", message: "full" });
    expect(await gatewayError(new Response("oops", { status: 502 }))).toMatchObject({ kind: "server" });
    // Prototype names from the server are unknown codes, not Object members.
    expect(await gatewayError(json({ error: { code: "constructor" } }, 400))).toMatchObject({ kind: "unknown" });
    expect(await gatewayError(json({ error: { code: "__proto__" } }, 503))).toMatchObject({ kind: "server" });
  });

  it("bounds the session request and reports a hung gateway as a timeout (SEC-CB1-004)", async () => {
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return Promise.reject(new DOMException("The operation timed out.", "TimeoutError"));
    }) as unknown as typeof fetch;
    await expect(createGateway("http://gw.test", fetchImpl).token()).rejects.toMatchObject({ kind: "timeout" });
  });

  it("reuses a stored session after a reload instead of asking for a new one", async () => {
    let sessions = 0;
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.endsWith("/v1/session")) {
        sessions += 1;
        return json({ token: `tok${sessions}`, expires_in: 900 }, 201);
      }
      return json({ ok: true });
    }) as unknown as typeof fetch;
    await createGateway("http://gw.test", fetchImpl).fetch("/a");
    await createGateway("http://gw.test", fetchImpl).fetch("/b"); // a new page load in the same tab
    expect(sessions).toBe(1);
    // A different gateway never receives that token.
    await createGateway("http://other.test", fetchImpl).fetch("/c");
    expect(sessions).toBe(2);
  });

  it("times out a hung request, keeps caller cancellations, and reports network failures as app errors", async () => {
    vi.useFakeTimers();
    try {
      const hang = vi.fn((url: string, init?: RequestInit) =>
        url.endsWith("/v1/session")
          ? Promise.resolve(json({ token: "t", expires_in: 900 }, 201))
          : new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
      ) as unknown as typeof fetch;
      const gateway = createGateway("http://gw.test", hang);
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
      if (url.endsWith("/v1/session")) return json({ token: "t", expires_in: 900 }, 201);
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    await expect(createGateway("http://gw.test", offline).fetch("/x")).rejects.toMatchObject({ kind: "network" });
  });

  it("does not drop a session that another request has just refreshed", async () => {
    let sessions = 0;
    let firstCall = true;
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/v1/session")) {
        sessions += 1;
        return json({ token: `tok${sessions}`, expires_in: 900 }, 201);
      }
      const auth = (init?.headers as Record<string, string>).Authorization;
      if (auth === "Bearer tok1" && firstCall) {
        firstCall = false;
        return json({ error: { code: "token_expired" } }, 401);
      }
      return json({ ok: auth });
    }) as unknown as typeof fetch;
    const gateway = createGateway("http://gw.test", fetchImpl);
    expect(await (await gateway.fetch("/a")).json()).toEqual({ ok: "Bearer tok2" });
    expect(await (await gateway.fetch("/b")).json()).toEqual({ ok: "Bearer tok2" });
    expect(sessions).toBe(2);
  });

  it("names unsupported languages in the error kind", async () => {
    expect(await gatewayError(json({ error: { code: "unsupported_language" } }, 400))).toMatchObject({ kind: "unsupported-language" });
  });

  it("reports a non-JSON session answer as an invalid response", async () => {
    const fetchImpl = vi.fn(async () => new Response("<html>", { status: 201 })) as unknown as typeof fetch;
    await expect(createGateway("http://gw.test", fetchImpl).token()).rejects.toMatchObject({ kind: "invalid-response" });
  });
});

describe("live translation adapter", () => {
  it("calls the gateway with provider codes and maps the answer", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      if (url.endsWith("/v1/session")) return json({ token: "t", expires_in: 900 }, 201);
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return json({ translation: "你好", source: null, target: "zh", numbers_verified: true, characters: 5 });
    }) as unknown as typeof fetch;
    const service = createLiveTranslationService(createGateway("http://gw.test", fetchImpl));
    const result = await service.translate({ text: "Hello", source: "auto", target: "zh-Hans" });
    expect(calls[0]).toEqual({ url: "http://gw.test/v1/translate", body: { text: "Hello", target: "zh" } });
    expect(result).toEqual({ text: "你好", source: "auto", target: "zh-Hans", detected: false });
  });

  it("retries once when the provider is briefly busy (503)", async () => {
    let calls = 0;
    const fetchImpl = (async (url: string) => {
      if (url.endsWith("/v1/session")) return json({ token: "t", expires_in: 900 }, 201);
      calls += 1;
      return calls === 1
        ? new Response(JSON.stringify({ error: { code: "busy" } }), { status: 503, headers: { "Retry-After": "0" } })
        : json({ translation: "Hola", source: "en", target: "es" });
    }) as unknown as typeof fetch;
    const service = createLiveTranslationService(createGateway("http://gw.test", fetchImpl));
    expect(await service.translate({ text: "Hello", source: "en", target: "es" })).toMatchObject({ text: "Hola" });
    expect(calls).toBe(2);
  });

  it("reports a missing gateway as unavailable", async () => {
    await expect(createLiveTranslationService(null).translate({ text: "Hi", source: "en", target: "es" })).rejects.toMatchObject({ kind: "unavailable" });
  });
});
