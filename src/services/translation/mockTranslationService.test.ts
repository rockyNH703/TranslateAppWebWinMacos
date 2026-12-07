import { describe, expect, it } from "vitest";
import { AppError } from "@/services/errors";
import { createMockTranslationService, guessLanguage } from "@/services/translation/mockTranslationService";

const service = createMockTranslationService({ latencyMs: 0 });

describe("mock translation service", () => {
  it("translates phrasebook entries in both directions", async () => {
    await expect(service.translate({ text: "Where is the nearest pharmacy?", source: "en", target: "pt" })).resolves.toMatchObject({
      text: "Onde fica a farmácia mais próxima?",
    });
    await expect(service.translate({ text: "Obrigado", source: "pt", target: "en" })).resolves.toMatchObject({ text: "Thank you" });
  });

  it("marks anything else as a demo result instead of pretending", async () => {
    const result = await service.translate({ text: "The quarterly report", source: "en", target: "ja" });
    expect(result.text).toBe("[JA] The quarterly report");
  });

  it("detects the source language when asked", async () => {
    const result = await service.translate({ text: "Gracias", source: "auto", target: "en" });
    expect(result).toMatchObject({ source: "es", detected: true, text: "Thank you" });
    expect(guessLanguage("こんにちは")).toBe("ja");
    expect(guessLanguage("Привет")).toBe("ru");
  });

  it("returns the text unchanged when source and target match", async () => {
    await expect(service.translate({ text: "Hello there", source: "en", target: "en" })).resolves.toMatchObject({ text: "Hello there" });
  });

  it("rejects empty text and honours cancellation", async () => {
    await expect(service.translate({ text: "  ", source: "en", target: "pt" })).rejects.toMatchObject({ kind: "invalid-request" });
    const slow = createMockTranslationService({ latencyMs: 1000 });
    const controller = new AbortController();
    const pending = slow.translate({ text: "Hello", source: "en", target: "pt", signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: "aborted" });
  });

  it("can simulate failures for tests", async () => {
    const failing = createMockTranslationService({ latencyMs: 0, failWith: () => new AppError("server", "boom") });
    await expect(failing.translate({ text: "Hello", source: "en", target: "pt" })).rejects.toMatchObject({ kind: "server" });
  });
});
