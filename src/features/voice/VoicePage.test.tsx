import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import VoicePage from "@/features/voice/VoicePage";
import { mapMediaError } from "@/features/voice/useRecorder";
import { renderWithProviders } from "@/test/render";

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
});
