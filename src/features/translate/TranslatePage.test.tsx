import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { useSettingsStore } from "@/features/settings/settingsStore";
import TranslatePage from "@/features/translate/TranslatePage";
import { useTranslatorStore } from "@/features/translate/translatorStore";
import { AppError } from "@/services/errors";
import { createMockTranslationService } from "@/services/translation/mockTranslationService";
import { renderWithProviders, testServices } from "@/test/render";

describe("Translate page", () => {
  it("translates while typing and shows the result in the ink card", async () => {
    useSettingsStore.setState({ sourceLanguage: "en", targetLanguage: "pt" });
    renderWithProviders(<TranslatePage />);
    await userEvent.type(screen.getByLabelText("Text to translate"), "Where is the nearest pharmacy?");
    expect(await screen.findByText("Onde fica a farmácia mais próxima?")).toBeInTheDocument();
    expect(screen.getByText("30 / 5,000", { exact: false })).toBeInTheDocument();
  });

  it("waits for the Translate button when translate-while-typing is off", async () => {
    useSettingsStore.setState({ sourceLanguage: "en", targetLanguage: "es", autoTranslate: false });
    renderWithProviders(<TranslatePage />);
    await userEvent.type(screen.getByLabelText("Text to translate"), "Hello");
    await new Promise((r) => setTimeout(r, 500));
    expect(screen.queryByText("Hola")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Translate" }));
    expect(await screen.findByText("Hola")).toBeInTheDocument();
  });

  it("copies the translation", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    useSettingsStore.setState({ sourceLanguage: "en", targetLanguage: "fr" });
    useTranslatorStore.getState().replaceInput("Thank you");
    renderWithProviders(<TranslatePage />);
    await userEvent.click(await screen.findByRole("button", { name: "Copy translation" }));
    expect(writeText).toHaveBeenCalledWith("Merci");
    expect(await screen.findByText("Translation copied")).toBeInTheDocument();
  });

  it("explains failures and recovers with Try again", async () => {
    let calls = 0;
    const translation = createMockTranslationService({
      latencyMs: 0,
      // Fails the first call and its single automatic retry; the manual retry then succeeds.
      failWith: () => (++calls <= 2 ? new AppError("network", "offline") : null),
    });
    useSettingsStore.setState({ sourceLanguage: "en", targetLanguage: "de" });
    useTranslatorStore.getState().replaceInput("Good morning");
    renderWithProviders(<TranslatePage />, { services: testServices({ translation }) });
    expect(await screen.findByText(/Can't reach the translation service/, {}, { timeout: 4000 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText("Guten Morgen")).toBeInTheDocument();
  });

  it("swaps languages and moves the translation into the text box", async () => {
    useSettingsStore.setState({ sourceLanguage: "en", targetLanguage: "pt" });
    useTranslatorStore.getState().replaceInput("Hello");
    renderWithProviders(<TranslatePage />);
    expect(await screen.findByText("Olá")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Swap languages" }));
    expect(useSettingsStore.getState()).toMatchObject({ sourceLanguage: "pt", targetLanguage: "en" });
    expect(screen.getByLabelText("Text to translate")).toHaveValue("Olá");
    expect(await screen.findByText("Hello")).toBeInTheDocument();
  });

  it("clears the text and returns to the empty state", async () => {
    useTranslatorStore.getState().replaceInput("Hello");
    renderWithProviders(<TranslatePage />);
    await userEvent.click(screen.getByRole("button", { name: "Clear text" }));
    expect(screen.getByLabelText("Text to translate")).toHaveValue("");
    await waitFor(() => expect(screen.getByText("Translation appears here")).toBeInTheDocument());
  });
});
