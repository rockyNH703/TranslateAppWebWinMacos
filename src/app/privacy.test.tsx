import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "@/app/App";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { wipeLegacyContent } from "@/lib/persist";
import { testServices } from "@/test/render";

afterEach(() => window.history.replaceState(null, "", "/"));

function everythingStored(): string {
  const dump = (storage: Storage) => Object.keys({ ...storage }).map((key) => `${key}=${storage.getItem(key)}`);
  return [...dump(localStorage), ...dump(sessionStorage)].join("\n");
}

describe("privacy: no translation content on the device", () => {
  it("writes neither the text nor its translation to browser storage during a translate flow", async () => {
    useSettingsStore.setState({ sourceLanguage: "en", targetLanguage: "pt" });
    const user = userEvent.setup();
    render(<App services={testServices()} />);
    await user.type(await screen.findByLabelText("Text to translate"), "Where is the nearest pharmacy?");
    expect(await screen.findByText("Onde fica a farmácia mais próxima?")).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 1700)); // past the old history settle time
    const stored = everythingStored();
    expect(stored).not.toContain("pharmacy");
    expect(stored).not.toContain("farmácia");
    expect(stored).toContain("verba.settings"); // preferences are still kept
  });

  it("wipes the old history, saved phrases and anonymous ids once on startup, keeping settings", () => {
    localStorage.setItem("verba.history", '{"state":{"entries":[{"sourceText":"secret"}]}}');
    localStorage.setItem("verba.saved", '{"state":{"phrases":[]}}');
    localStorage.setItem("verba.clientId", "abc");
    localStorage.setItem("verba.settings", '{"state":{"theme":"dark"}}');
    sessionStorage.setItem("verba.session", '{"token":"old"}');
    wipeLegacyContent();
    expect(Object.keys({ ...localStorage })).toEqual(["verba.settings"]);
    expect(sessionStorage.getItem("verba.session")).toBeNull();
  });
});
