/**
 * Progressive MP3 playback through Media Source Extensions: a clip starts playing once its first bytes are appended,
 * instead of after the whole download.
 */

const MP3 = "audio/mpeg";

export type Mp3MediaSource = typeof MediaSource;

/** The MediaSource that can play MP3 while it downloads here (ManagedMediaSource on Safari and iOS 17.1+), if any. */
export function mp3MediaSource(): Mp3MediaSource | undefined {
  const scope = globalThis as { ManagedMediaSource?: Mp3MediaSource; MediaSource?: Mp3MediaSource };
  return [scope.ManagedMediaSource, scope.MediaSource].find((Source) => Source?.isTypeSupported(MP3));
}

/** Detaches what the element plays, so the MediaSource behind it can be collected. */
export function releaseAudio(audio: HTMLAudioElement): void {
  audio.removeAttribute("src");
  audio.load();
}

export interface StreamedMp3 {
  /** The whole clip; null when the network broke mid-stream (what arrived still plays). */
  clip: Blob | null;
  /** False when the MediaSource played none or only part of it (it refused data): the caller plays `clip` itself. */
  streamed: boolean;
}

/**
 * Plays an MP3 body on `audio` while it downloads, starting after the first appended chunk, and resolves once the body
 * has ended. Aborting `signal` stops reading, revokes the object URL and detaches the MediaSource (AbortError).
 * Rejects when nothing could be played (the caller falls back).
 */
export async function streamMp3(
  audio: HTMLAudioElement,
  body: ReadableStream<Uint8Array<ArrayBuffer>>,
  signal: AbortSignal,
  Source: Mp3MediaSource,
): Promise<StreamedMp3> {
  const source = new Source();
  const url = URL.createObjectURL(source);
  const reader = body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let buffer: SourceBuffer | undefined;
  let appended = 0;
  let complete = false;
  let broken = false; // the SourceBuffer refused data (QuotaExceededError, decode error)
  let started: Promise<void> | undefined;
  let playError: unknown;

  const stopReading = () => {
    reader.cancel().catch(() => undefined);
    URL.revokeObjectURL(url);
  };
  const stop = () => {
    stopReading();
    releaseAudio(audio);
  };
  signal.addEventListener("abort", stop, { once: true });
  audio.addEventListener("ended", () => releaseAudio(audio), { once: true });

  // A SourceBuffer takes one append at a time: queued chunks go in on each `updateend`, then the stream is ended.
  const pump = () => {
    if (!buffer || buffer.updating || broken || source.readyState !== "open") return;
    if (appended === chunks.length) {
      if (complete) source.endOfStream();
      return;
    }
    try {
      buffer.appendBuffer(chunks[appended]);
      appended += 1;
    } catch {
      broken = true;
    }
  };

  source.addEventListener(
    "sourceopen",
    () => {
      URL.revokeObjectURL(url); // attached: the element holds the MediaSource now
      try {
        buffer = source.addSourceBuffer(MP3);
      } catch {
        broken = true;
        return;
      }
      buffer.addEventListener("error", () => (broken = true)); // fires before that append's `updateend`
      buffer.addEventListener("updateend", () => {
        if (!broken && !started) {
          started = audio.play();
          started.catch((error: unknown) => {
            playError = error;
            stopReading();
          });
        }
        pump();
      });
      pump();
    },
    { once: true },
  );
  audio.disableRemotePlayback = true; // Safari opens a ManagedMediaSource only without AirPlay
  audio.src = url;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      pump();
    }
  } catch (error) {
    if (signal.aborted) throw error;
    if (!started) {
      stop();
      throw error;
    }
    complete = true; // the network broke mid-stream: play what has arrived
    pump();
    return { clip: null, streamed: true };
  }
  if (signal.aborted) throw new DOMException("The clip was superseded.", "AbortError");
  if (playError) {
    stop();
    throw playError;
  }
  complete = true;
  pump();
  const clip = new Blob(chunks, { type: MP3 });
  if (!started || broken) {
    URL.revokeObjectURL(url); // in case the MediaSource never opened
    return { clip, streamed: false };
  }
  // A short body can end before playback begins: a refused play() still reaches the caller's fallback.
  await started.catch((error: unknown) => {
    stop();
    throw error;
  });
  return { clip, streamed: true };
}
