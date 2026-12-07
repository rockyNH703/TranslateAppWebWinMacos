/**
 * AudioWorklet: converts microphone audio (any sample rate) to 16 kHz mono PCM16 in 100 ms frames, with the frame's
 * level, for realtime speech recognition. Runs on the audio thread, so the UI thread never touches samples.
 */
declare const sampleRate: number;
declare function registerProcessor(name: string, processor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

const TARGET_RATE = 16_000;
const FRAME_SAMPLES = 1600; // 100 ms

class Pcm16Capture extends AudioWorkletProcessor {
  private readonly step = sampleRate / TARGET_RATE;
  private position = 0;
  private previous = 0;
  private frame = new Int16Array(FRAME_SAMPLES);
  private filled = 0;
  private energy = 0;

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0]?.[0];
    if (!input || input.length === 0) return true;
    // Linear interpolation from the context rate to 16 kHz; sample -1 is the last sample of the previous block.
    for (;;) {
      const index = Math.floor(this.position);
      if (index + 1 >= input.length) break;
      const fraction = this.position - index;
      const a = index < 0 ? this.previous : input[index];
      const b = input[index + 1];
      this.push(a + (b - a) * fraction);
      this.position += this.step;
    }
    this.previous = input[input.length - 1];
    this.position -= input.length;
    return true;
  }

  private push(sample: number): void {
    const clamped = Math.max(-1, Math.min(1, sample));
    this.frame[this.filled] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    this.energy += clamped * clamped;
    this.filled += 1;
    if (this.filled === FRAME_SAMPLES) {
      const level = Math.min(1, Math.sqrt(this.energy / FRAME_SAMPLES) * 4);
      this.port.postMessage({ pcm: this.frame.buffer, level }, [this.frame.buffer]);
      this.frame = new Int16Array(FRAME_SAMPLES);
      this.filled = 0;
      this.energy = 0;
    }
  }
}

registerProcessor("pcm16-capture", Pcm16Capture);
