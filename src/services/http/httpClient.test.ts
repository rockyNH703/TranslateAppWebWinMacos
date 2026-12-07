import { describe, expect, it, vi } from "vitest";
import { createHttpClient } from "@/services/http/httpClient";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const parseText = (data: unknown) => {
  if (typeof data === "object" && data !== null && typeof (data as { text?: unknown }).text === "string") {
    return (data as { text: string }).text;
  }
  throw new Error("bad shape");
};

describe("http client", () => {
  it("sends JSON and validates the answer", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ text: "ok" }));
    const client = createHttpClient({ baseUrl: "https://api.example.com/", fetchImpl, getHeaders: () => ({ "X-Session": "s" }) });
    await expect(client.request({ path: "/translate", body: { q: 1 } }, parseText)).resolves.toBe("ok");
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.com/translate");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ "Content-Type": "application/json", "X-Session": "s" });
  });

  it.each([
    [429, "rate-limited"],
    [401, "permission-denied"],
    [503, "server"],
    [400, "invalid-request"],
  ])("maps HTTP %i to %s", async (status, kind) => {
    const client = createHttpClient({ baseUrl: "https://x", fetchImpl: vi.fn().mockResolvedValue(json({}, status)) });
    await expect(client.request({ path: "/" }, parseText)).rejects.toMatchObject({ kind, status });
  });

  it("rejects bodies that are not JSON or not the expected shape", async () => {
    const bad = createHttpClient({ baseUrl: "https://x", fetchImpl: vi.fn().mockResolvedValue(new Response("<html>")) });
    await expect(bad.request({ path: "/" }, parseText)).rejects.toMatchObject({ kind: "invalid-response" });
    const wrong = createHttpClient({ baseUrl: "https://x", fetchImpl: vi.fn().mockResolvedValue(json({ nope: true })) });
    await expect(wrong.request({ path: "/" }, parseText)).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("reports network failures, timeouts and cancellation separately", async () => {
    const offline = createHttpClient({ baseUrl: "https://x", fetchImpl: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) });
    await expect(offline.request({ path: "/" }, parseText)).rejects.toMatchObject({ kind: "network" });

    const hanging: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        const abort = () => reject(new DOMException("Aborted", "AbortError"));
        // Like real fetch: an already-aborted signal rejects at once.
        if (init?.signal?.aborted) abort();
        init?.signal?.addEventListener("abort", abort);
      });
    const slow = createHttpClient({ baseUrl: "https://x", fetchImpl: hanging });
    await expect(slow.request({ path: "/", timeoutMs: 10 }, parseText)).rejects.toMatchObject({ kind: "timeout" });

    const controller = new AbortController();
    const pending = slow.request({ path: "/", signal: controller.signal }, parseText);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: "aborted" });
  });
});
