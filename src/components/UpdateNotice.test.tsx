import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UpdateNotice } from "@/components/UpdateNotice";

const invoke = vi.hoisted(() => vi.fn());
const listen = vi.hoisted(() => vi.fn(async () => () => undefined));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen }));
const platformOs = vi.hoisted(() => ({ value: "windows" }));
vi.mock("@/platform/platform", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  get os() {
    return platformOs.value;
  },
}));

/** A desktop shell answering `commands` (a missing command rejects, like an older shell). */
function shell(commands: Record<string, () => unknown>) {
  Object.assign(window, { __TAURI_INTERNALS__: {} });
  invoke.mockImplementation(async (name: string) => {
    const answer = commands[name];
    if (!answer) throw new Error(`Command ${name} not found`);
    return answer();
  });
}

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <UpdateNotice />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  platformOs.value = "windows";
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  invoke.mockReset();
});

describe("UpdateNotice", () => {
  it("shows nothing in a browser or on an up-to-date shell", async () => {
    show();
    shell({ shell_info: () => ({ version: "0.3.0" }), shell_update_status: () => ({ ready: null }) });
    show();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("offers Restart now for a downloaded update, and says so when it can't install", async () => {
    shell({
      shell_info: () => ({ version: "0.3.0" }),
      shell_update_status: () => ({ ready: "0.3.1" }),
      shell_update_install: () => Promise.reject(new Error("update failed: network")),
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    show();
    expect(await screen.findByText("Verba for Windows 0.3.1 is ready.")).toBeVisible();
    expect(screen.getByText(/It installs when you close the app\./)).toBeVisible();
    await userEvent.setup().click(screen.getByRole("button", { name: "Restart now" }));
    expect(invoke).toHaveBeenCalledWith("shell_update_install");
    expect(await screen.findByText("Couldn't update. Check your connection and try again.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Restart now" })).toBeEnabled();
  });

  it("on a Mac, says the update installs when Verba quits (closing the window keeps it running)", async () => {
    platformOs.value = "macos";
    shell({ shell_info: () => ({ version: "0.3.2" }), shell_update_status: () => ({ ready: "0.3.3" }) });
    show();
    expect(await screen.findByText(/It installs when you quit Verba\./)).toBeVisible();
  });

  it("tells an old shell without updates to install the latest version, with no button", async () => {
    shell({ shell_info: () => ({ version: "0.1.0" }) });
    show();
    expect(await screen.findByText(/Install the latest version\./)).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
