import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "@/app/App";
import { mockMatchMedia, testServices } from "@/test/render";

afterEach(() => window.history.pushState({}, "", "/"));

describe("App", () => {
  it("renders the translator with a skip link and phone navigation on small screens", async () => {
    render(<App services={testServices()} />);
    expect(await screen.findByLabelText("Text to translate")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#main");
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(nav).toHaveTextContent("Conversation");
    expect(screen.getByRole("link", { name: "Voice" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
  });

  it("navigates with the desktop sidebar and lazy-loads pages", async () => {
    mockMatchMedia((query) => query.includes("min-width"));
    render(<App services={testServices()} />);
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(nav).toHaveTextContent("Conversation");
    expect(nav).not.toHaveTextContent("History");
    expect(nav).not.toHaveTextContent("Saved");
    await userEvent.click(screen.getByRole("link", { name: "Voice" }));
    expect(await screen.findByRole("heading", { name: "Voice", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Voice" })).toHaveAttribute("aria-current", "page");
    expect(document.title).toBe("Voice · Verba");
  });

  it("supports keyboard shortcuts for navigation", async () => {
    mockMatchMedia((query) => query.includes("min-width"));
    render(<App services={testServices()} />);
    await screen.findByLabelText("Text to translate");
    await userEvent.keyboard("{Alt>}{2}{/Alt}");
    expect(await screen.findByRole("heading", { name: "Conversation", level: 1 })).toBeInTheDocument();
  });

  it("shows a not-found page for unknown addresses", async () => {
    window.history.pushState({}, "", "/nowhere");
    render(<App services={testServices()} />);
    expect(await screen.findByText("Page not found")).toBeInTheDocument();
  });
});
