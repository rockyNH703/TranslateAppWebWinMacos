import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import SettingsPage from "@/features/settings/SettingsPage";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { renderWithProviders } from "@/test/render";

describe("Settings page", () => {
  it("changes theme, history and typing preferences", async () => {
    renderWithProviders(<SettingsPage />, { path: "/settings" });
    await userEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(useSettingsStore.getState().theme).toBe("dark");

    await userEvent.click(screen.getByRole("switch", { name: "Save history" }));
    expect(useSettingsStore.getState().saveHistory).toBe(false);
    await userEvent.click(screen.getByRole("switch", { name: "Translate while typing" }));
    expect(useSettingsStore.getState().autoTranslate).toBe(false);
  });

  it("changes the default target language with the picker", async () => {
    renderWithProviders(<SettingsPage />, { path: "/settings" });
    await userEvent.click(screen.getByRole("button", { name: /^To: Spanish/ }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByRole("searchbox"), "japanese");
    await userEvent.click(within(dialog).getByRole("option", { name: /Japanese/ }));
    expect(useSettingsStore.getState().targetLanguage).toBe("ja");
  });

  it("lists the keyboard shortcuts", () => {
    renderWithProviders(<SettingsPage />, { path: "/settings" });
    const shortcuts = screen.getByRole("region", { name: "Keyboard shortcuts" });
    expect(within(shortcuts).getByText("Swap languages")).toBeInTheDocument();
    expect(within(shortcuts).getByText("Translate now")).toBeInTheDocument();
  });
});
