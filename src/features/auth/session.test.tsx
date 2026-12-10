import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/app/App";
import { createDefaultServices } from "@/app/services";
import { useConversationStore } from "@/features/conversation/conversationStore";
import { useSessionStore } from "@/features/auth/sessionStore";
import { useTranslatorStore } from "@/features/translate/translatorStore";
import { resetSpeechCache } from "@/hooks/useSpeak";
import { AppError } from "@/services/errors";
import { FakeBroadcastChannel, mockMatchMedia, TEST_ACCOUNT, testAuth, testServices } from "@/test/render";

vi.mock("@/hooks/useSpeak", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useSpeak")>()),
  resetSpeechCache: vi.fn(),
}));

function at(path: string) {
  window.history.replaceState(null, "", path);
}

beforeEach(() => {
  FakeBroadcastChannel.instances = [];
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
  mockMatchMedia((query) => query.includes("min-width"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  at("/");
});

async function signInWithForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText("Email"), TEST_ACCOUNT.email);
  await user.type(screen.getByLabelText("Password", { selector: "input" }), TEST_ACCOUNT.password);
  await user.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("route guard", () => {
  it("sends a signed-out visitor to Sign in, replacing the entry, and returns them to the page they asked for", async () => {
    at("/voice");
    const replace = vi.spyOn(window.history, "replaceState");
    const user = userEvent.setup();
    render(<App services={testServices({ auth: testAuth(false) })} />);
    expect(await screen.findByRole("heading", { name: "Sign in", level: 1 })).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe("/sign-in?next=%2Fvoice");
    expect(replace).toHaveBeenCalled();
    expect(screen.queryByRole("navigation", { name: "Main" })).not.toBeInTheDocument();

    await signInWithForm(user);
    expect(await screen.findByRole("heading", { name: "Voice", level: 1 })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/voice");
  });

  it("never returns to another site after sign-in", async () => {
    at("/sign-in?next=%2F%2Fevil.example%2Fx");
    const user = userEvent.setup();
    render(<App services={testServices({ auth: testAuth(false) })} />);
    await signInWithForm(user);
    expect(await screen.findByLabelText("Text to translate")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
  });

  it("moves a signed-in user away from the auth screens", async () => {
    at("/sign-up");
    render(<App services={testServices()} />);
    expect(await screen.findByLabelText("Text to translate")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
  });

  it("shows a loading skeleton, not the sign-in screen, while the session is restored", async () => {
    at("/");
    const auth = testAuth();
    let finish: (value: Awaited<ReturnType<typeof auth.getSession>>) => void = () => {};
    vi.spyOn(auth, "getSession").mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<App services={testServices({ auth })} />);
    expect(screen.getByLabelText("Loading Verba")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("heading", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Text to translate")).not.toBeInTheDocument();
    await act(async () => finish({ id: "u1", name: "Ada", email: "ada@example.com", emailVerified: true, twoFactorEnabled: false }));
    expect(await screen.findByLabelText("Text to translate")).toBeInTheDocument();
  });

  it("explains when the session can't be checked and tries again on request", async () => {
    at("/");
    const auth = testAuth();
    const getSession = vi.spyOn(auth, "getSession").mockRejectedValueOnce(new AppError("network", "offline"));
    const user = userEvent.setup();
    render(<App services={testServices({ auth })} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/can't check your sign-in/i);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByLabelText("Text to translate")).toBeInTheDocument();
    expect(getSession).toHaveBeenCalledTimes(2);
  });

  it("has no History or Saved screens any more", async () => {
    at("/history");
    render(<App services={testServices()} />);
    expect(await screen.findByText("Page not found")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "History" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Saved" })).not.toBeInTheDocument();
  });
});

describe("signing out", () => {
  it("clears every piece of content in memory, tells other tabs, and leaves nothing behind Back", async () => {
    at("/");
    const queryClient = new QueryClient();
    const user = userEvent.setup();
    render(<App services={testServices()} queryClient={queryClient} />);
    await user.type(await screen.findByLabelText("Text to translate"), "Hello");
    expect(await screen.findByText("Hola")).toBeInTheDocument();
    act(() => void useConversationStore.getState().addTurn("me", "Good morning"));
    expect(queryClient.getQueryCache().getAll().length).toBeGreaterThan(0);

    await user.click(screen.getByRole("link", { name: "Settings" }));
    await user.click(await screen.findByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("heading", { name: "Sign in", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("You're signed out.");
    expect(window.location.pathname).toBe("/sign-in");
    expect(useTranslatorStore.getState()).toMatchObject({ input: "", requestText: "" });
    expect(useConversationStore.getState().turns).toEqual([]);
    expect(queryClient.getQueryCache().find({ queryKey: ["translate"] })).toBeUndefined();
    expect(resetSpeechCache).toHaveBeenCalled();
    expect(FakeBroadcastChannel.instances.flatMap((c) => c.posted)).toEqual(["signed-out"]);

    // Back lands on the guard again, never on the old screen or its text.
    await act(async () => {
      window.history.back();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByRole("heading", { name: "Sign in", level: 1 })).toBeInTheDocument();
    expect(screen.queryByText("Hola")).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue("Hello")).not.toBeInTheDocument();
  });

  it("follows a sign-out in another tab without echoing it back", async () => {
    at("/");
    render(<App services={testServices()} />);
    await screen.findByLabelText("Text to translate");
    act(() => useTranslatorStore.getState().replaceInput("Thank you"));
    const channel = FakeBroadcastChannel.instances.find((c) => !c.closed);
    act(() => channel?.receive("signed-out"));
    expect(await screen.findByRole("heading", { name: "Sign in", level: 1 })).toBeInTheDocument();
    expect(useTranslatorStore.getState().input).toBe("");
    expect(FakeBroadcastChannel.instances.flatMap((c) => c.posted)).toEqual([]);
  });

  it("explains an expired session on the sign-in screen", async () => {
    at("/conversation");
    render(<App services={testServices()} />);
    await screen.findByRole("heading", { name: "Conversation", level: 1 });
    act(() => useSessionStore.getState().signedOut("expired"));
    expect(await screen.findByRole("status")).toHaveTextContent("Your session ended. Sign in again to continue.");
    expect(window.location.pathname).toBe("/sign-in");
  });

  it("signs out everywhere: revokes every session, clears content, tells other tabs and says why", async () => {
    at("/settings");
    const auth = testAuth();
    const revokeAll = vi.spyOn(auth, "revokeSessions");
    const user = userEvent.setup();
    render(<App services={testServices({ auth })} />);
    act(() => useTranslatorStore.getState().replaceInput("Thank you"));
    await user.click(await screen.findByRole("button", { name: "Sign out everywhere" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Sign out everywhere" }));

    expect(await screen.findByRole("heading", { name: "Sign in", level: 1 })).toBeInTheDocument();
    expect(revokeAll).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("You were signed out on all devices.");
    expect(window.location.pathname).toBe("/sign-in");
    expect(useTranslatorStore.getState().input).toBe("");
    expect(FakeBroadcastChannel.instances.flatMap((c) => c.posted)).toEqual(["signed-out"]);
  });

  it("stays signed in and says so when signing out everywhere fails", async () => {
    at("/settings");
    const auth = testAuth();
    vi.spyOn(auth, "revokeSessions").mockRejectedValue(new AppError("network", "offline"));
    const user = userEvent.setup();
    render(<App services={testServices({ auth })} />);
    await user.click(await screen.findByRole("button", { name: "Sign out everywhere" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Sign out everywhere" }));
    expect(await screen.findByText(/Couldn't sign out everywhere/)).toBeInTheDocument();
    expect(useSessionStore.getState().status).toBe("signed-in");
  });

  it("checks the session again when the tab comes back, and signs out a device that was signed out elsewhere", async () => {
    at("/");
    const auth = testAuth();
    render(<App services={testServices({ auth })} />);
    await screen.findByLabelText("Text to translate");
    const getSession = vi.spyOn(auth, "getSession").mockResolvedValue(null);
    const later = Date.now() + 5 * 60_000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(await screen.findByRole("heading", { name: "Sign in", level: 1 })).toBeInTheDocument();
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("Your session ended. Sign in again to continue.");
  });

  it("does not re-check the session on every quick tab switch, and ignores a failed check", async () => {
    at("/");
    const auth = testAuth();
    render(<App services={testServices({ auth })} />);
    await screen.findByLabelText("Text to translate");
    const getSession = vi.spyOn(auth, "getSession").mockRejectedValue(new AppError("network", "offline"));
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(getSession).not.toHaveBeenCalled();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5 * 60_000);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));
    expect(useSessionStore.getState().status).toBe("signed-in");
  });

  it("keeps the first reason when a late expiry follows a sign-out", () => {
    useSessionStore.getState().signedIn({ id: "u1", name: "Ada", email: "ada@example.com", emailVerified: true, twoFactorEnabled: false });
    useSessionStore.getState().signedOut("signed-out");
    useSessionStore.getState().signedOut("expired"); // an in-flight gateway call found the session gone
    expect(useSessionStore.getState().notice).toBe("signed-out");
  });

  it("keeps the user signed in and says so when sign-out fails", async () => {
    at("/settings");
    const auth = testAuth();
    vi.spyOn(auth, "signOut").mockRejectedValue(new AppError("network", "offline"));
    const user = userEvent.setup();
    render(<App services={testServices({ auth })} />);
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByText(/Couldn't sign out/)).toBeInTheDocument();
    expect(useSessionStore.getState().status).toBe("signed-in");
  });
});

describe("live wiring", () => {
  it("signs the app out when the gateway finds the session has ended", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 401 })),
    );
    const services = createDefaultServices({ apiMode: "live", apiBaseUrl: "http://gw.test" });
    useSessionStore.getState().signedIn({ id: "u1", name: "Ada", email: "ada@example.com", emailVerified: true, twoFactorEnabled: false });
    await expect(services.gateway?.token()).rejects.toMatchObject({ kind: "signed-out" });
    await waitFor(() => expect(useSessionStore.getState()).toMatchObject({ status: "signed-out", notice: "expired" }));
  });
});
