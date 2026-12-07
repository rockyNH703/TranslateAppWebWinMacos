import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import HistoryPage from "@/features/history/HistoryPage";
import { type HistoryEntry, useHistoryStore } from "@/features/history/historyStore";
import { useSavedStore } from "@/features/saved/savedStore";
import { useTranslatorStore } from "@/features/translate/translatorStore";
import { renderWithProviders } from "@/test/render";

const now = Date.now();
const entries: HistoryEntry[] = [
  { id: "1", kind: "text", sourceText: "Where is the station?", translatedText: "Onde fica a estação?", source: "en", target: "pt", createdAt: now },
  { id: "2", kind: "voice", sourceText: "Thank you", translatedText: "Gracias", source: "en", target: "es", createdAt: now - 1000 },
  { id: "3", kind: "conversation", sourceText: "Good morning", translatedText: "Bonjour", source: "en", target: "fr", createdAt: now - 26 * 3600_000 },
];

describe("History page", () => {
  it("shows a helpful empty state", () => {
    renderWithProviders(<HistoryPage />, { path: "/history" });
    expect(screen.getByText("No translations yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear history" })).toBeDisabled();
  });

  it("groups by day, searches and filters by type", async () => {
    useHistoryStore.setState({ entries });
    renderWithProviders(<HistoryPage />, { path: "/history" });
    expect(screen.getByRole("heading", { name: "Today" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Yesterday" })).toBeInTheDocument();

    await userEvent.type(screen.getByRole("searchbox", { name: "Search history" }), "gracias");
    expect(await screen.findByText("Thank you")).toBeInTheDocument();
    expect(screen.queryByText("Where is the station?")).not.toBeInTheDocument();

    await userEvent.clear(screen.getByRole("searchbox", { name: "Search history" }));
    await userEvent.click(screen.getByRole("radio", { name: "conversation" }));
    expect(await screen.findByText("Good morning")).toBeInTheDocument();
    expect(screen.queryByText("Thank you")).not.toBeInTheDocument();
  });

  it("deletes one entry, stars another and opens one in the translator", async () => {
    useHistoryStore.setState({ entries });
    const { location } = renderWithProviders(<HistoryPage />, { path: "/history" });
    const firstRow = screen.getByText("Where is the station?").closest("li");
    if (!firstRow) throw new Error("row not found");
    await userEvent.click(within(firstRow).getByRole("button", { name: "Save phrase" }));
    expect(useSavedStore.getState().phrases).toHaveLength(1);
    await userEvent.click(within(firstRow).getByRole("button", { name: "Delete from history" }));
    expect(useHistoryStore.getState().entries.map((e) => e.id)).toEqual(["2", "3"]);

    await userEvent.click(screen.getByRole("button", { name: /Open “Thank you”/ }));
    expect(useTranslatorStore.getState().input).toBe("Thank you");
    expect(location.history?.at(-1)).toBe("/");
  });

  it("asks before clearing everything", async () => {
    useHistoryStore.setState({ entries });
    renderWithProviders(<HistoryPage />, { path: "/history" });
    await userEvent.click(screen.getByRole("button", { name: "Clear history" }));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(useHistoryStore.getState().entries).toHaveLength(3);
    await userEvent.click(screen.getByRole("button", { name: "Clear history" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Clear history" }));
    expect(useHistoryStore.getState().entries).toHaveLength(0);
  });
});
