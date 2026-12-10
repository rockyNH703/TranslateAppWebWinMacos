import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPkce, pkceChallenge, waitForBrowserSignIn } from "@/platform/desktopAuth";

const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn(), openUrl: vi.fn(), unlisten: vi.fn() }));
const appEnv = vi.hoisted(() => ({ apiMode: "live" as const, apiBaseUrl: "https://api.example" as string | null }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: native.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: native.listen }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: native.openUrl }));
vi.mock("@/config/env", async (original) => ({ ...(await original<typeof import("@/config/env")>()), env: appEnv }));

type Handler = (event: { payload: unknown }) => void;
const PORT = 49152;
let handlers: Handler[] = [];

beforeEach(() => {
  handlers = [];
  appEnv.apiBaseUrl = "https://api.example";
  native.listen.mockImplementation(async (_event: string, handler: Handler) => {
    handlers.push(handler);
    return native.unlisten;
  });
  native.invoke.mockImplementation(async (command: string) => (command === "desktop_auth_listen" ? PORT : undefined));
  native.openUrl.mockResolvedValue(undefined);
});
afterEach(() => vi.clearAllMocks());

/** Waits until the browser was opened and returns the address it was given. */
async function openedUrl(): Promise<URL> {
  await vi.waitFor(() => expect(native.openUrl).toHaveBeenCalled());
  return new URL(String(native.openUrl.mock.calls[0][0]));
}

const emit = (payload: unknown) => handlers.forEach((handler) => handler({ payload }));

describe("PKCE for the desktop sign-in", () => {
  it("derives the S256 challenge (RFC 7636 appendix B)", async () => {
    expect(await pkceChallenge("dBjftJeZ4CVP-mJ92K9rHaFDHOGFiNHWmBQOP2dU-jY")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("makes a fresh 64-character verifier and a state that fit the server's rules", async () => {
    const first = await createPkce();
    const second = await createPkce();
    expect(first.verifier).toMatch(/^[A-Za-z0-9_-]{64}$/);
    expect(first.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.challenge).toBe(await pkceChallenge(first.verifier));
    expect(first.state).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    expect(second.verifier).not.toBe(first.verifier);
    expect(second.state).not.toBe(first.state);
  });
});

describe("sign-in through the system browser", () => {
  it("listens first, then opens the web page with the port, challenge and state, and returns the code with its verifier", async () => {
    const pending = waitForBrowserSignIn(new AbortController().signal);
    const url = await openedUrl();
    const state = url.searchParams.get("state") ?? "";
    expect(`${url.origin}${url.pathname}`).toBe("https://api.example/desktop-sign-in");
    expect(url.searchParams.get("port")).toBe(String(PORT));
    expect(native.invoke).toHaveBeenCalledWith("desktop_auth_listen", { state });
    expect(native.listen).toHaveBeenCalledWith("desktop-auth", expect.any(Function));
    expect(native.listen.mock.invocationCallOrder[0]).toBeLessThan(native.invoke.mock.invocationCallOrder[0]);

    emit({ state: "another-flow-state-0000", code: "not-ours" });
    emit({ state, code: "one-time-code" });
    const result = await pending;
    expect(result.code).toBe("one-time-code");
    expect(url.searchParams.get("challenge")).toBe(await pkceChallenge(result.verifier));
    expect(native.unlisten).toHaveBeenCalled();
  });

  it.each([
    ["timeout", { kind: "timeout", code: "BROWSER_TIMEOUT" }],
    ["state_mismatch", { kind: "invalid-response", code: "BROWSER_SIGN_IN_FAILED" }],
    ["bad_request", { kind: "invalid-response", code: "BROWSER_SIGN_IN_FAILED" }],
  ])("fails clearly when the app's listener reports %s", async (error, expected) => {
    const pending = waitForBrowserSignIn(new AbortController().signal);
    const state = (await openedUrl()).searchParams.get("state");
    emit({ state, error });
    await expect(pending).rejects.toMatchObject(expected);
    expect(native.unlisten).toHaveBeenCalled();
  });

  it("refuses a code that doesn't look like one", async () => {
    const pending = waitForBrowserSignIn(new AbortController().signal);
    const state = (await openedUrl()).searchParams.get("state");
    emit({ state, code: "<script>" });
    await expect(pending).rejects.toMatchObject({ code: "BROWSER_SIGN_IN_FAILED" });
  });

  it("stops the app's listener when cancelled", async () => {
    const controller = new AbortController();
    const pending = waitForBrowserSignIn(controller.signal);
    await openedUrl();
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: "aborted" });
    expect(native.invoke).toHaveBeenCalledWith("desktop_auth_cancel");
    expect(native.unlisten).toHaveBeenCalled();
  });

  it("says the browser couldn't be opened, and stops listening", async () => {
    native.openUrl.mockRejectedValue("no default browser");
    await expect(waitForBrowserSignIn(new AbortController().signal)).rejects.toMatchObject({ code: "BROWSER_UNAVAILABLE" });
    expect(native.invoke).toHaveBeenCalledWith("desktop_auth_cancel");
    expect(native.unlisten).toHaveBeenCalled();
  });

  it("asks for an app update when this shell has no loopback listener", async () => {
    native.invoke.mockImplementation(async (command: string) => {
      if (command === "desktop_auth_listen") throw "Command desktop_auth_listen not found";
    });
    await expect(waitForBrowserSignIn(new AbortController().signal)).rejects.toMatchObject({ code: "SHELL_OUTDATED" });
    expect(native.openUrl).not.toHaveBeenCalled();
    expect(native.unlisten).toHaveBeenCalled();
  });

  it("does nothing native without a configured API address", async () => {
    appEnv.apiBaseUrl = null;
    await expect(waitForBrowserSignIn(new AbortController().signal)).rejects.toMatchObject({ code: "BROWSER_UNAVAILABLE" });
    expect(native.invoke).not.toHaveBeenCalled();
    expect(native.openUrl).not.toHaveBeenCalled();
  });
});
