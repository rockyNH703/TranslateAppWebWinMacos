import { useEffect, useState, useSyncExternalStore } from "react";
import { useServices } from "@/app/services";
import { type LiveAsrState, reduceAsrMessage } from "@/features/voice/useRealtimeAsr";
import type { TranslateRequest, TranslateResult } from "@/services/translation/types";

/** Segment requests in flight at once: enough to keep up with speech without flooding the provider. */
export const MAX_CONCURRENT_SEGMENTS = 2;
/** One try per segment (the translation service already retries a failed provider call once); then a Retry button. */
const MAX_ATTEMPTS = 1;

export interface Segment {
  readonly id: number;
  readonly text: string;
  readonly status: "pending" | "done" | "error";
  readonly translation: string;
  readonly result: TranslateResult | null;
  readonly error: unknown;
}

interface Entry {
  key: string;
  source: string;
  target: string;
  segment: Segment;
  attempts: number;
  /** Set while a request is in flight; a settled request whose controller is no longer this one is ignored. */
  controller: AbortController | null;
}

const normalise = (text: string) => text.replace(/\s+/g, " ").trim();

/** Scripts written without spaces between sentences (Chinese, Japanese, Thai, Lao, Khmer, Burmese). */
const NO_SPACE_TARGETS = /^(zh|ja|th|lo|km|my)(-|$)/;
export const sentenceSeparator = (target: string) => (NO_SPACE_TARGETS.test(target) ? "" : " ");

/**
 * Translates an ordered list of sentences one request per sentence, at most MAX_CONCURRENT_SEGMENTS at a time, keeping
 * the output in sentence order whatever order the answers arrive in. Plain TypeScript (no React), so it is unit-tested.
 */
export function createSegmentTranslator(translate: (request: TranslateRequest) => Promise<TranslateResult>) {
  let entries: Entry[] = [];
  let snapshot: readonly Segment[] = [];
  let nextId = 1;
  const listeners = new Set<() => void>();

  const publish = () => {
    snapshot = entries.map((e) => e.segment);
    listeners.forEach((listener) => listener());
  };
  const cancel = (entry: Entry) => {
    const controller = entry.controller;
    entry.controller = null;
    controller?.abort();
  };

  const run = (entry: Entry) => {
    const controller = new AbortController();
    entry.controller = controller;
    entry.attempts += 1;
    translate({ text: entry.segment.text, source: entry.source, target: entry.target, signal: controller.signal }).then(
      (result) => {
        if (entry.controller !== controller) return;
        entry.controller = null;
        entry.segment = { ...entry.segment, status: "done", translation: result.text, result, error: null };
        pump();
        publish();
      },
      (error: unknown) => {
        if (entry.controller !== controller) return;
        entry.controller = null;
        if (entry.attempts >= MAX_ATTEMPTS) entry.segment = { ...entry.segment, status: "error", error };
        pump(); // a segment still pending is queued again; the earliest queued segment goes first
        publish();
      },
    );
  };

  const pump = () => {
    let active = entries.filter((e) => e.controller).length;
    for (const entry of entries) {
      if (active >= MAX_CONCURRENT_SEGMENTS) return;
      if (entry.segment.status === "pending" && !entry.controller) {
        run(entry);
        active += 1;
      }
    }
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    /** Makes the segments match `texts` by position: unchanged ones are kept, changed or removed ones are cancelled. */
    sync(texts: readonly string[], source: string, target: string) {
      let changed = texts.length !== entries.length;
      const next = texts.map((text, i): Entry => {
        const key = `${source}\n${target}\n${text}`;
        const old = entries[i];
        if (old?.key === key) return old;
        changed = true;
        if (old) cancel(old);
        const segment: Segment = { id: nextId++, text, status: "pending", translation: "", result: null, error: null };
        return { key, source, target, segment, attempts: 0, controller: null };
      });
      entries.slice(texts.length).forEach(cancel);
      if (!changed) return;
      entries = next;
      pump();
      publish();
    },
    /** Translates a failed segment again (once more automatically if that fails too). */
    retry(id: number) {
      const entry = entries.find((e) => e.segment.id === id && e.segment.status === "error");
      if (!entry) return;
      entry.segment = { ...entry.segment, status: "pending", error: null };
      entry.attempts = 0;
      pump();
      publish();
    },
    /** Cancels every request and forgets every segment. */
    reset() {
      entries.forEach(cancel);
      entries = [];
      publish();
    },
  };
}

/**
 * The sentences to translate for a live speech session: the confirmed ones while listening; once the user has stopped
 * (or the session ended), also the words still on screen, so Stop does not wait for the provider to confirm them.
 * Bounded by MAX_INPUT_CHARS exactly like the transcript itself.
 */
export function spokenSegments(asr: LiveAsrState): string[] {
  if (asr.status === "listening") return asr.finals;
  return reduceAsrMessage(asr, { type: "final", text: asr.partial }).finals;
}

/**
 * Live sentence-level translation: each sentence in `texts` is translated as soon as it appears. Requests are
 * cancelled when their sentence changes or goes away, on reset() and on unmount.
 */
export function useSegmentTranslation(texts: readonly string[], source: string, target: string) {
  const { translation } = useServices();
  const [translator] = useState(() => createSegmentTranslator((request) => translation.translate(request)));
  const segments = useSyncExternalStore(translator.subscribe, translator.getSnapshot);
  // Sentences never contain a newline once normalised, so the joined key round-trips exactly.
  const key = texts.map(normalise).filter(Boolean).join("\n");
  useEffect(() => translator.sync(key ? key.split("\n") : [], source, target), [translator, key, source, target]);
  useEffect(() => () => translator.reset(), [translator]);

  // The segments must also match the current sentences: they lag one effect behind a changed transcript.
  const current = segments.map((s) => s.text).join("\n") === key;
  const complete = current && segments.length > 0 && segments.every((s) => s.status === "done");
  const separator = sentenceSeparator(target);
  const firstOpen = segments.findIndex((s) => s.status !== "done");
  const lead = firstOpen < 0 ? segments : segments.slice(0, firstOpen);
  return {
    segments,
    /** Every segment is translated: `text` is the whole translation. */
    complete,
    pending: segments.some((s) => s.status === "pending"),
    failed: segments.find((s) => s.status === "error") ?? null,
    sourceText: segments.map((s) => s.text).join(" "),
    text: segments.flatMap((s) => (s.status === "done" ? [s.translation] : [])).join(separator),
    /** The translated sentences before the first unfinished one: what is safe to announce, in order. */
    lead: { count: lead.length, sourceText: lead.map((s) => s.text).join(" "), text: lead.map((s) => s.translation).join(separator) },
    separator,
    retry: translator.retry,
    reset: translator.reset,
  };
}
