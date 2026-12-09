import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { useSessionStore } from "@/features/auth/sessionStore";
import { useConversationStore } from "@/features/conversation/conversationStore";
import { DEFAULT_SETTINGS, useSettingsStore } from "@/features/settings/settingsStore";
import { useTranslatorStore } from "@/features/translate/translatorStore";

// Browser APIs that jsdom does not implement but the app and Radix use.
function defaultMatchMedia(query: string): MediaQueryList {
  return {
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  } as MediaQueryList;
}
window.matchMedia = defaultMatchMedia;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
window.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= function scrollIntoView() {};
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
window.scrollTo = () => {};

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  window.matchMedia = defaultMatchMedia;
  useSettingsStore.setState({ ...DEFAULT_SETTINGS });
  useSessionStore.setState({ status: "loading", user: null, notice: null, pendingEmail: null, pendingUnverified: false });
  useTranslatorStore.setState({ input: "", requestText: "" });
  useConversationStore.setState({ turns: [], languages: { me: "en", them: "es" } });
});
