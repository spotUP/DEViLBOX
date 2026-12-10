/**
 * WebSID voice stems for live channel isolation, in step with the mix.
 *
 * The emulator renders in chunks (emu_compute_audio_samples, about one frame
 * of audio) and the ScriptProcessor plays buffers of another size, so a
 * buffer's mix spans parts of one or more chunks. Each chunk's stems are
 * queued here when the chunk is rendered; after the player fills a buffer the
 * frames it played are every queued frame except the `pending` frames its
 * resampler still holds for the next buffer (OutputTransformer
 * _numberOfSamplesToRender). take() hands out exactly those frames, so stem
 * frame i lines up with mix frame i.
 */
export class SidStemFifo {
  private chunks: { data: Float32Array[]; read: number }[] = [];
  private queued = 0;

  readonly channels: number;

  constructor(channels: number) { this.channels = channels; }

  /** Queue one rendered chunk: `sample(ch, i)` is stem channel ch (voice ch >> 1, side ch & 1) at frame i. */
  push(frames: number, sample: (ch: number, i: number) => number): void {
    if (frames <= 0) return;
    const data = Array.from({ length: this.channels }, (_, ch) => {
      const a = new Float32Array(frames);
      for (let i = 0; i < frames; i++) a[i] = sample(ch, i);
      return a;
    });
    this.chunks.push({ data, read: 0 });
    this.queued += frames;
  }

  clear(): void {
    this.chunks = [];
    this.queued = 0;
  }

  /**
   * Fill out[ch][0..n) with the stem frames the mix just played. Frames with
   * no stem (stems switched on mid-chunk) are zero at the front; frames older
   * than this buffer are dropped.
   */
  take(out: Float32Array<ArrayBuffer>[], n: number, pending: number): void {
    const played = Math.max(0, this.queued - Math.max(0, pending));
    const count = Math.min(played, n);
    for (const o of out) o.fill(0, 0, n - count);
    this.advance(played - count, null, 0);
    this.advance(count, out, n - count);
  }

  private advance(frames: number, out: Float32Array<ArrayBuffer>[] | null, at: number): void {
    let w = at;
    while (frames > 0 && this.chunks.length > 0) {
      const c = this.chunks[0];
      const k = Math.min(frames, c.data[0].length - c.read);
      if (out) for (let ch = 0; ch < this.channels; ch++) out[ch]?.set(c.data[ch].subarray(c.read, c.read + k), w);
      c.read += k; w += k; frames -= k; this.queued -= k;
      if (c.read === c.data[0].length) this.chunks.shift();
    }
  }
}
