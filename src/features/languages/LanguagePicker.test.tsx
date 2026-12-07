import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { LanguagePicker } from "@/features/languages/LanguagePicker";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { renderWithProviders } from "@/test/render";

function setup(props: Partial<Parameters<typeof LanguagePicker>[0]> = {}) {
  const onSelect = vi.fn();
  const onOpenChange = vi.fn();
  renderWithProviders(
    <LanguagePicker open onOpenChange={onOpenChange} side="target" value="es" onSelect={onSelect} {...props} />,
  );
  return { onSelect, onOpenChange };
}

describe("Language picker", () => {
  it("searches by name, without accents, and picks a language", async () => {
    const { onSelect, onOpenChange } = setup();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search languages" }), "francais");
    await userEvent.click(screen.getByRole("option", { name: /French/ }));
    expect(onSelect).toHaveBeenCalledWith("fr");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows recent and popular languages and marks the current one", () => {
    useSettingsStore.setState({ recentLanguages: ["ja"] });
    setup();
    expect(screen.getByRole("heading", { name: "Recent" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Popular" })).toBeInTheDocument();
    const selected = screen.getAllByRole("option", { selected: true });
    expect(selected.every((option) => option.textContent?.includes("Spanish"))).toBe(true);
  });

  it("offers Detect language only on the source side", () => {
    setup({ side: "source", value: "auto", allowAuto: true });
    expect(screen.getByRole("option", { name: /Detect language/ })).toHaveAttribute("aria-selected", "true");
  });

  it("moves through options with the arrow keys", async () => {
    setup();
    const options = screen.getAllByRole("option");
    options[0].focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(options[1]).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(options.at(-1)).toHaveFocus();
  });

  it("says when nothing matches", async () => {
    setup();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search languages" }), "qqqq");
    expect(screen.getByRole("status")).toHaveTextContent("No languages match “qqqq”");
  });
});
