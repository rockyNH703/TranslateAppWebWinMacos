import { describe, expect, it } from "vitest";
import { type LiveAsrState, reduceAsrMessage } from "@/features/voice/useRealtimeAsr";
import { MAX_INPUT_CHARS } from "@/services/translation/types";

const listening: LiveAsrState = { status: "listening", finals: [], partial: "", error: null };

describe("reduceAsrMessage", () => {
  it("moves from connecting to listening on ready", () => {
    expect(reduceAsrMessage({ ...listening, status: "connecting" }, { type: "ready" }).status).toBe("listening");
  });

  it("shows partials and appends finals", () => {
    const partial = reduceAsrMessage(listening, { type: "partial", text: "Hel" });
    expect(partial.partial).toBe("Hel");
    expect(reduceAsrMessage(partial, { type: "final", text: "Hello" })).toMatchObject({ finals: ["Hello"], partial: "" });
  });

  it("maps busy and unauthorized errors and ignores other messages", () => {
    expect(reduceAsrMessage(listening, { type: "error", code: "busy" })).toMatchObject({ status: "error", error: "busy" });
    expect(reduceAsrMessage(listening, { type: "error", code: "unauthorized" }).error).toBe("unauthorized");
    expect(reduceAsrMessage(listening, { type: "unknown" })).toBe(listening);
  });

  it("stops growing the transcript at the translation input limit", () => {
    const full = { ...listening, finals: ["a".repeat(MAX_INPUT_CHARS - 10)] };
    expect(reduceAsrMessage(full, { type: "final", text: "b".repeat(20) }).finals).toEqual(full.finals);
    expect(reduceAsrMessage(full, { type: "final", text: "short" }).finals).toHaveLength(2);
  });
});
