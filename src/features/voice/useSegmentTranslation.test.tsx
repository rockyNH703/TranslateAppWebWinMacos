import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { ServicesContext } from "@/app/services";
import { createSegmentTranslator, MAX_CONCURRENT_SEGMENTS, sentenceSeparator, spokenSegments, useSegmentTranslation } from "@/features/voice/useSegmentTranslation";
import { AppError } from "@/services/errors";
import type { TranslateRequest, TranslateResult } from "@/services/translation/types";
import { testServices } from "@/test/render";

/** A translate function whose answers the test releases one by one, in any order. */
function deferredTranslate() {
  const calls: { request: TranslateRequest; resolve: () => void; reject: (error: unknown) => void }[] = [];
  const translate = vi.fn(
    (request: TranslateRequest) =>
      new Promise<TranslateResult>((resolve, reject) => {
        calls.push({
          request,
          resolve: () => resolve({ text: `<${request.text}>`, source: request.source, target: request.target, detected: false }),
          reject,
        });
      }),
  );
  return { translate, calls };
}

const settle = () => act(async () => {});

describe("createSegmentTranslator", () => {
  it("keeps sentence order when answers arrive out of order, with at most two requests in flight", async () => {
    const { translate, calls } = deferredTranslate();
    const translator = createSegmentTranslator(translate);
    translator.sync(["One", "Two", "Three", "Four"], "en", "es");
    expect(MAX_CONCURRENT_SEGMENTS).toBe(2);
    expect(calls.map((c) => c.request.text)).toEqual(["One", "Two"]);

    calls[1].resolve();
    await settle();
    expect(translator.getSnapshot().map((s) => s.status)).toEqual(["pending", "done", "pending", "pending"]);
    expect(calls.map((c) => c.request.text)).toEqual(["One", "Two", "Three"]); // a freed slot starts the next one

    calls[2].resolve();
    await settle();
    calls[0].resolve();
    await settle();
    calls[3].resolve();
    await settle();
    expect(translator.getSnapshot().map((s) => s.translation)).toEqual(["<One>", "<Two>", "<Three>", "<Four>"]);
    expect(translate).toHaveBeenCalledTimes(4);
  });

  it("sends no duplicate request for an unchanged sentence and cancels one whose words changed", async () => {
    const { translate, calls } = deferredTranslate();
    const translator = createSegmentTranslator(translate);
    translator.sync(["Hello", "how are"], "en", "es");
    translator.sync(["Hello", "how are"], "en", "es");
    expect(translate).toHaveBeenCalledTimes(2);

    translator.sync(["Hello", "how are you"], "en", "es");
    expect(calls[1].request.signal?.aborted).toBe(true);
    expect(calls[2].request.text).toBe("how are you");
    calls[1].resolve(); // a late answer for the old words is ignored
    await settle();
    expect(translator.getSnapshot()[1]).toMatchObject({ text: "how are you", status: "pending" });
  });

  it("cancels every request on reset and ignores their late answers", async () => {
    const { translate, calls } = deferredTranslate();
    const translator = createSegmentTranslator(translate);
    translator.sync(["One", "Two"], "en", "es");
    translator.reset();
    expect(calls.every((c) => c.request.signal?.aborted)).toBe(true);
    calls.forEach((c) => c.resolve());
    await settle();
    expect(translator.getSnapshot()).toEqual([]);
  });

  it("shows a failed sentence as failed (no extra try: the service retries provider failures) until the user retries", async () => {
    const { translate, calls } = deferredTranslate();
    const translator = createSegmentTranslator(translate);
    translator.sync(["One", "Two"], "en", "es");
    calls[0].reject(new AppError("network", "down"));
    calls[1].resolve();
    await settle();
    expect(calls).toHaveLength(2); // no automatic second request per sentence
    const [failed, done] = translator.getSnapshot();
    expect(failed).toMatchObject({ text: "One", status: "error" });
    expect(done.status).toBe("done");

    translator.retry(failed.id);
    expect(translator.getSnapshot()[0].status).toBe("pending");
    calls[2].resolve();
    await settle();
    expect(translator.getSnapshot().map((s) => s.translation)).toEqual(["<One>", "<Two>"]);
  });
});

describe("sentenceSeparator", () => {
  it("joins Chinese, Japanese and Thai sentences without spaces, others with one", () => {
    expect(["zh-Hans", "zh-Hant", "ja", "th"].map(sentenceSeparator)).toEqual(["", "", "", ""]);
    expect(["en", "es", "hi", "fr"].map(sentenceSeparator)).toEqual([" ", " ", " ", " "]);
  });
});

describe("spokenSegments", () => {
  it("adds the words still on screen once the user has stopped", () => {
    const base = { finals: ["Hello."], partial: "How are", error: null };
    expect(spokenSegments({ ...base, status: "listening" })).toEqual(["Hello."]);
    expect(spokenSegments({ ...base, status: "finishing" })).toEqual(["Hello.", "How are"]);
  });
});

describe("useSegmentTranslation", () => {
  it("cancels in-flight requests on unmount", () => {
    const { translate, calls } = deferredTranslate();
    const services = testServices({ translation: { kind: "mock", translate } });
    const wrapper = ({ children }: { children: ReactNode }) => <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
    const { result, unmount } = renderHook(() => useSegmentTranslation(["Hello"], "en", "es"), { wrapper });
    expect(result.current.pending).toBe(true);
    unmount();
    expect(calls[0].request.signal?.aborted).toBe(true);
  });
});
