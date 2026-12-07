import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import ConversationPage from "@/features/conversation/ConversationPage";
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
});
