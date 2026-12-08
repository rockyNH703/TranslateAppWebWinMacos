import { render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { describe, expect, it, vi } from "vitest";
import { preloadable } from "@/lib/preloadable";

const Hello = ({ name }: { name: string }) => <p>Hello {name}</p>;

describe("preloadable", () => {
  it("renders a preloaded component directly, without a Suspense fallback", async () => {
    const Screen = preloadable(async () => ({ default: Hello }));
    await Screen.preload();
    render(
      <Suspense fallback={<p>Loading</p>}>
        <Screen name="Ana" />
      </Suspense>,
    );
    expect(screen.getByText("Hello Ana")).toBeInTheDocument();
    expect(screen.queryByText("Loading")).toBeNull();
  });

  it("loads on first render when not preloaded, and retries a failed download", async () => {
    const load = vi.fn<() => Promise<{ default: typeof Hello }>>().mockRejectedValueOnce(new TypeError("offline")).mockResolvedValue({ default: Hello });
    const Screen = preloadable(load);
    await expect(Screen.preload()).rejects.toThrow("offline");
    render(
      <Suspense fallback={<p>Loading</p>}>
        <Screen name="Ben" />
      </Suspense>,
    );
    expect(await screen.findByText("Hello Ben")).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
