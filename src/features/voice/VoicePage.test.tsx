import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeSocket, fakeGateway, installLiveSpeechFakes, uninstallLiveSpeechFakes } from "@/features/voice/fakeLiveSpeech";
import VoicePage from "@/features/voice/VoicePage";
import { mapMediaError } from "@/features/voice/useRecorder";
import { useSettingsStore } from "@/features/settings/settingsStore";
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

    it("disables the microphone, with the reason, for a source language without speech recognition", async () => {
      installLiveSpeechFakes();
      useSettingsStore.setState({ sourceLanguage: "de", targetLanguage: "es" });
      renderWithProviders(<VoicePage />, { path: "/voice", services: testServices({ gateway: fakeGateway() }) });
      expect(await screen.findByText(/Live speech isn't available in German/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Start listening" })).toBeDisabled();
    });
  });
});
