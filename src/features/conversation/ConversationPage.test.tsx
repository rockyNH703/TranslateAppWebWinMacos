import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import ConversationPage from "@/features/conversation/ConversationPage";
import { useConversationStore } from "@/features/conversation/conversationStore";
import { FakeSocket, fakeGateway, installLiveSpeechFakes, uninstallLiveSpeechFakes } from "@/features/voice/fakeLiveSpeech";
import { useHistoryStore } from "@/features/history/historyStore";
import { AppError } from "@/services/errors";
import { createMockTranslationService } from "@/services/translation/mockTranslationService";
import { renderWithProviders, testServices } from "@/test/render";

describe("Conversation page", () => {
  it("translates each turn for the other person and alternates speakers", async () => {
    renderWithProviders(<ConversationPage />, { path: "/conversation" });
    expect(screen.getByText("Start a conversation")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/Message from you/), "Hello{Enter}");
    expect(await screen.findByText("Hola")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Them/ })).toHaveAttribute("aria-checked", "true");

    await userEvent.type(screen.getByLabelText(/Message from them/), "Gracias{Enter}");
    expect(await screen.findByText("Thank you")).toBeInTheDocument();
    expect(useHistoryStore.getState().entries.map((e) => e.kind)).toEqual(["conversation", "conversation"]);
  });

  it("shows a retry when a turn fails", async () => {
    let calls = 0;
    const translation = createMockTranslationService({
      latencyMs: 0,
      failWith: () => (++calls === 1 ? new AppError("timeout", "slow") : null),
    });
    renderWithProviders(<ConversationPage />, { path: "/conversation", services: testServices({ translation }) });
    await userEvent.type(screen.getByLabelText(/Message from you/), "Good morning{Enter}");
    expect(await screen.findByText(/took too long/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Retry/ }));
    expect(await screen.findByText("Buenos días")).toBeInTheDocument();
  });

  describe("voice turns (live mode)", () => {
    afterEach(uninstallLiveSpeechFakes);

    it("adds a spoken turn exactly like a typed one and translates it", async () => {
      const mic = installLiveSpeechFakes();
      const user = userEvent.setup();
      renderWithProviders(<ConversationPage />, { path: "/conversation", services: testServices({ gateway: fakeGateway() }) });

      await user.click(await screen.findByRole("button", { name: "Speak as you in English" }));
      mic.grant();
      await act(async () => {});
      const socket = FakeSocket.instances[0];
      expect(socket.url).toContain("?language=en");
      act(() => socket.ready());
      act(() => socket.receive({ type: "partial", text: "Hel" }));
      expect(screen.getByText("Hel")).toBeInTheDocument();
      // One microphone at a time: the speaker and languages are locked while it listens.
      expect(screen.getByRole("radio", { name: /Them/ })).toBeDisabled();

      act(() => socket.receive({ type: "final", text: "Hello" }));
      await user.click(screen.getByRole("button", { name: "Stop and translate" }));
      expect(mic.track.stop).toHaveBeenCalled();
      act(() => socket.receive({ type: "committed" }));

      expect(await screen.findByText("Hola")).toBeInTheDocument();
      expect(useConversationStore.getState().turns).toMatchObject([{ speaker: "me", text: "Hello", from: "en", to: "es", status: "done" }]);
      expect(useHistoryStore.getState().entries.map((e) => e.kind)).toEqual(["conversation"]);
      expect(screen.getByRole("radio", { name: /Them/ })).toHaveAttribute("aria-checked", "true");
    });

    it("translates each sentence while the speaker talks and adds the turn once, already translated, on Stop", async () => {
      const mic = installLiveSpeechFakes();
      const translation = createMockTranslationService({ latencyMs: 0 });
      const translate = vi.spyOn(translation, "translate");
      const user = userEvent.setup();
      renderWithProviders(<ConversationPage />, { path: "/conversation", services: testServices({ gateway: fakeGateway(), translation }) });

      await user.click(await screen.findByRole("button", { name: "Speak as you in English" }));
      mic.grant();
      await act(async () => {});
      const socket = FakeSocket.instances[0];
      act(() => socket.ready());
      act(() => socket.receive({ type: "final", text: "Hello" }));
      act(() => socket.receive({ type: "partial", text: "Thank you" }));
      await waitFor(() => expect(translate).toHaveBeenCalledTimes(1));
      expect(useConversationStore.getState().turns).toHaveLength(0);

      await user.click(screen.getByRole("button", { name: "Stop and translate" }));
      act(() => socket.receive({ type: "final", text: "Thank you" }));
      await waitFor(() => expect(translate).toHaveBeenCalledTimes(2)); // the words on screen at Stop
      await act(async () => {});
      act(() => socket.receive({ type: "committed" }));

      expect(useConversationStore.getState().turns).toMatchObject([{ text: "Hello Thank you", status: "done", translation: "Hola Gracias" }]);
      expect(await screen.findByText("Hola Gracias")).toBeInTheDocument();
      expect(translate).toHaveBeenCalledTimes(2);
      expect(useHistoryStore.getState().entries).toHaveLength(1);
    });

    it("reuses the sentences already translated when the turn ends first, and sends only the rest", async () => {
      const mic = installLiveSpeechFakes();
      const translation = createMockTranslationService({ latencyMs: 0 });
      const translate = vi.spyOn(translation, "translate");
      const user = userEvent.setup();
      renderWithProviders(<ConversationPage />, { path: "/conversation", services: testServices({ gateway: fakeGateway(), translation }) });

      await user.click(await screen.findByRole("button", { name: "Speak as you in English" }));
      mic.grant();
      await act(async () => {});
      const socket = FakeSocket.instances[0];
      act(() => socket.ready());
      act(() => socket.receive({ type: "final", text: "Hello" }));
      await waitFor(() => expect(translate).toHaveBeenCalledTimes(1));
      // The provider confirms new last words and ends the session before any tail translation could finish.
      act(() => {
        socket.receive({ type: "final", text: "Thank you" });
        socket.receive({ type: "committed" });
      });

      await waitFor(() => expect(useConversationStore.getState().turns).toMatchObject([{ text: "Hello Thank you", status: "done", translation: "Hola Gracias" }]));
      expect(translate.mock.calls.map(([r]) => r.text)).not.toContain("Hello Thank you"); // never the whole text again
      void mic;
    });

    it("disables the microphone, with the reason, for a language without speech recognition", async () => {
      installLiveSpeechFakes();
      useConversationStore.setState({ languages: { me: "de", them: "es" } });
      renderWithProviders(<ConversationPage />, { path: "/conversation", services: testServices({ gateway: fakeGateway(["es"]) }) });
      expect(await screen.findByText(/Live speech isn't available in German/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Speak as you in German" })).toBeDisabled();
    });

    it("names each language button by its visible text", () => {
      renderWithProviders(<ConversationPage />, { path: "/conversation" });
      expect(screen.getByRole("button", { name: "You English, change language" })).toBeInTheDocument();
    });
  });
});
