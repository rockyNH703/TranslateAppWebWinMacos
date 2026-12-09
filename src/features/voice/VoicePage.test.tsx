import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeSocket, fakeGateway, installLiveSpeechFakes, uninstallLiveSpeechFakes } from "@/features/voice/fakeLiveSpeech";
import VoicePage from "@/features/voice/VoicePage";
import { mapMediaError } from "@/features/voice/useRecorder";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { useHistoryStore } from "@/features/history/historyStore";
import { AppError } from "@/services/errors";
import { createMockTranslationService } from "@/services/translation/mockTranslationService";
import { renderWithProviders, testServices } from "@/test/render";

afterEach(() => {
  Reflect.deleteProperty(navigator, "mediaDevices");
  vi.unstubAllGlobals();
});

describe("Voice page", () => {
  it("explains when the browser cannot record", async () => {
    renderWithProviders(<VoicePage />, { path: "/voice" });
    await userEvent.click(screen.getByRole("button", { name: "Start recording" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Recording isn't available here");
  });

  it("explains how to allow the microphone when permission is denied", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn().mockRejectedValue(new DOMException("denied", "NotAllowedError")) },
    });
    vi.stubGlobal("MediaRecorder", class {});
    renderWithProviders(<VoicePage />, { path: "/voice" });
    await userEvent.click(screen.getByRole("button", { name: "Start recording" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Microphone access is off");
    expect(alert).toHaveTextContent(/allow microphone access/i);
  });

  it("maps media errors to user states", () => {
    expect(mapMediaError(new DOMException("", "NotFoundError"))).toBe("no-device");
    expect(mapMediaError(new DOMException("", "NotReadableError"))).toBe("failed");
    expect(mapMediaError(new DOMException("", "SecurityError"))).toBe("denied");
  });

  describe("live mode", () => {
    afterEach(uninstallLiveSpeechFakes);

    it("translates what was heard when the connection drops, and keeps it when listening again", async () => {
      const mic = installLiveSpeechFakes();
      useSettingsStore.setState({ sourceLanguage: "en", targetLanguage: "es" });
      const user = userEvent.setup();
      renderWithProviders(<VoicePage />, { path: "/voice", services: testServices({ gateway: fakeGateway() }) });

      await user.click(screen.getByRole("button", { name: "Start listening" }));
      mic.grant();
      await act(async () => {});
      act(() => FakeSocket.instances[0].ready());
      act(() => FakeSocket.instances[0].receive({ type: "partial", text: "Hello" }));
      act(() => FakeSocket.instances[0].serverClose(1006));

      expect(await screen.findByText("Hola")).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent("Connection lost");

      await user.click(screen.getByRole("button", { name: "Start listening" }));
      expect(screen.getByText("Hello")).toBeInTheDocument();
      expect(screen.getByText("Hola")).toBeInTheDocument();
    });

    it("starts translating on Stop and reuses that answer when the provider confirms the same words", async () => {
      const mic = installLiveSpeechFakes();
      useSettingsStore.setState({ sourceLanguage: "en", targetLanguage: "es" });
      const translation = createMockTranslationService({ latencyMs: 0 });
      const translate = vi.spyOn(translation, "translate");
      const user = userEvent.setup();
      renderWithProviders(<VoicePage />, { path: "/voice", services: testServices({ gateway: fakeGateway(), translation }) });

      await user.click(screen.getByRole("button", { name: "Start listening" }));
      mic.grant();
      await act(async () => {});
      act(() => FakeSocket.instances[0].ready());
      act(() => FakeSocket.instances[0].receive({ type: "partial", text: "Hello" }));
      await user.click(screen.getByRole("button", { name: "Stop listening" }));
      expect(translate).toHaveBeenCalledTimes(1); // before the provider has confirmed anything
      act(() => FakeSocket.instances[0].receive({ type: "final", text: "Hello" }));
      act(() => FakeSocket.instances[0].receive({ type: "committed" }));

      expect(await screen.findByText("Hola")).toBeInTheDocument();
      expect(translate).toHaveBeenCalledTimes(1);
    });

    async function startListening(translation = createMockTranslationService({ latencyMs: 0 })) {
      const mic = installLiveSpeechFakes();
      useSettingsStore.setState({ sourceLanguage: "en", targetLanguage: "es" });
      const translate = vi.spyOn(translation, "translate");
      const user = userEvent.setup();
      renderWithProviders(<VoicePage />, { path: "/voice", services: testServices({ gateway: fakeGateway(), translation }) });
      await user.click(screen.getByRole("button", { name: "Start listening" }));
      mic.grant();
      await act(async () => {});
      act(() => FakeSocket.instances[0].ready());
      return { user, translate, socket: FakeSocket.instances[0] };
    }

    it("translates each sentence while the user speaks; Stop shows the whole translation at once and saves one history entry", async () => {
      const { user, translate, socket } = await startListening();
      act(() => socket.receive({ type: "final", text: "Hello" }));
      const card = await screen.findByRole("region", { name: "Translation" });
      expect(await within(card).findByText(/^Hola$/)).toBeInTheDocument();
      expect(within(card).getByText("Live")).toBeInTheDocument();
      expect(within(card).queryByRole("button", { name: "Copy translation" })).not.toBeInTheDocument();

      act(() => socket.receive({ type: "final", text: "Thank you" }));
      expect(await within(card).findByText("Hola Gracias")).toBeInTheDocument(); // one in-order live region
      expect(translate).toHaveBeenCalledTimes(2);

      await user.click(screen.getByRole("button", { name: "Stop listening" }));
      // Every sentence was already translated: no request, and the result is complete before the provider confirms.
      expect(translate).toHaveBeenCalledTimes(2);
      expect(within(card).getByRole("button", { name: "Copy translation" })).toBeInTheDocument();
      expect(within(card).queryByText("Live")).not.toBeInTheDocument();
      expect(useHistoryStore.getState().entries).toHaveLength(0); // saved once the session is over

      act(() => socket.receive({ type: "committed" }));
      expect(useHistoryStore.getState().entries).toMatchObject([{ kind: "voice", sourceText: "Hello Thank you", translatedText: "Hola Gracias" }]);
      expect(translate).toHaveBeenCalledTimes(2);
    });

    it("shows a failed sentence with a Retry button instead of dropping it, and keeps later ones", async () => {
      let failures = 0;
      const translation = createMockTranslationService({
        latencyMs: 0,
        failWith: (request) => (request.text === "Hello" && ++failures <= 1 ? new AppError("network", "down") : null),
      });
      const { user, translate, socket } = await startListening(translation);
      act(() => socket.receive({ type: "final", text: "Hello" }));
      act(() => socket.receive({ type: "final", text: "Thank you" }));
      const retry = await screen.findByRole("button", { name: "Retry translating: Hello" });
      expect(translate.mock.calls.filter(([r]) => r.text === "Hello")).toHaveLength(1); // the service retries provider failures itself
      expect(screen.getByText(/Part of this wasn't translated/)).toBeInTheDocument();
      expect(screen.getByText("Gracias")).toBeInTheDocument();

      await user.click(retry);
      expect(await screen.findByText("Hola Gracias")).toBeInTheDocument();
      expect(screen.queryByText(/Part of this wasn't translated/)).not.toBeInTheDocument();
    });

    it("disables the microphone, with the reason, for a source language without speech recognition", async () => {
      installLiveSpeechFakes();
      useSettingsStore.setState({ sourceLanguage: "de", targetLanguage: "es" });
      renderWithProviders(<VoicePage />, { path: "/voice", services: testServices({ gateway: fakeGateway() }) });
      expect(await screen.findByText(/Live speech isn't available in German/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Start listening" })).toBeDisabled();
    });
  });
});
