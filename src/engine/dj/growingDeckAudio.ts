/**
 * A deck's audio while its song is still rendering: a buffer of the whole song's length that the render fills from
 * the front. The deck plays the rendered part and waits where it ends.
 */
import type { DeckEngine, DeckId } from './DeckEngine';

const PEAK_BINS = 800;
/** Rendered audio a deck needs ahead of it to start, or to go on after it waited, seconds. */
const LEAD_SEC = 5;
/** A playing deck waits this far before the end of the rendered part: more than a check interval at any deck speed plus Key Lock's read-ahead. */
const EDGE_SEC = 1;
const CHECK_MS = 100;

export class GrowingDeckAudio {
  readonly buffer: AudioBuffer;
  /** Overview peaks of the rendered part (computeWaveformFromPCM's bins). */
  readonly peaks = new Float32Array(PEAK_BINS);
  state: 'rendering' | 'whole' | 'failed' = 'rendering';
  private renderedFrames = 0;

  constructor(seconds: number, sampleRate: number) {
    this.buffer = new AudioBuffer({ numberOfChannels: 2, length: Math.round(seconds * sampleRate), sampleRate });
  }

  get renderedSeconds(): number { return this.renderedFrames / this.buffer.sampleRate; }

  write(at: number, left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>): void {
    this.buffer.copyToChannel(left, 0, at);
    this.buffer.copyToChannel(right, 1, at);
    const perBin = Math.max(1, Math.floor(this.buffer.length / PEAK_BINS));
    for (let i = 0; i < left.length; i++) {
      const bin = Math.floor((at + i) / perBin);
      if (bin >= PEAK_BINS) break;
      const sample = (Math.abs(left[i]) + Math.abs(right[i])) * 0.5;
      if (sample > this.peaks[bin]) this.peaks[bin] = sample;
    }
    this.renderedFrames = Math.min(this.buffer.length, Math.max(this.renderedFrames, at + left.length));
  }

  finish(left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>): void {
    this.write(0, left, right);
    this.state = 'whole';
  }

  /** Enough to play, and it sounds: a render that is silent so far waits for its end, which refuses a silent song. */
  get canStart(): boolean {
    return this.renderedSeconds >= Math.min(LEAD_SEC, this.buffer.duration) && this.peaks.some((peak) => peak > 0);
  }
}

/**
 * Keeps a deck inside the rendered part: it waits at the edge and goes on by itself, still "playing" for the user.
 * After a failed render it stops there. Ends when the song is whole or the deck holds other audio.
 */
export function holdAtRenderEdge(
  deck: Pick<DeckEngine, 'isPlaying' | 'pause' | 'play'> & { audioPlayer: Pick<DeckEngine['audioPlayer'], 'getAudioBuffer' | 'getPosition'> },
  audio: GrowingDeckAudio,
  user: { isPlaying: () => boolean; stopped: () => void },
): void {
  let held = false;
  const timer = setInterval(() => {
    if (deck.audioPlayer.getAudioBuffer() !== audio.buffer) { clearInterval(timer); return; }
    if (!user.isPlaying()) held = false;
    const ahead = audio.state === 'whole' ? Infinity : audio.renderedSeconds - deck.audioPlayer.getPosition();
    // Nothing more comes after a failure: play what is there.
    if (held && ahead >= (audio.state === 'failed' ? EDGE_SEC : LEAD_SEC)) {
      held = false;
      deck.play().catch((err: unknown) => { console.warn('[DJ] The deck could not go on after it waited for its render:', err); user.stopped(); });
    } else if (user.isPlaying() && ahead < EDGE_SEC) {
      if (deck.isPlaying()) deck.pause();
      held = audio.state !== 'failed';
      if (!held) user.stopped();
    }
    if (audio.state === 'whole') clearInterval(timer);
  }, CHECK_MS);
}

let probe: Promise<boolean> | null = null;

/**
 * Whether a playing AudioBufferSourceNode hears samples written into its buffer after it started. Chrome shares the
 * buffer; the specification also allows a copy, and there a deck must wait for the whole render.
 */
export function sourceHearsLaterWrites(): Promise<boolean> {
  return probe ??= (async () => {
    try {
      const ctx = new OfflineAudioContext(1, 512, 48000);
      const buffer = ctx.createBuffer(1, 512, 48000);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start();
      void ctx.suspend(256 / 48000).then(() => {
        buffer.copyToChannel(new Float32Array(256).fill(0.5), 0, 256);
        return ctx.resume();
      });
      return (await ctx.startRendering()).getChannelData(0)[400] === 0.5;
    } catch {
      return false;
    }
  })();
}

const earlyStarts = new Set<(deckId: DeckId, fileName: string) => void>();

/** A deck holds the first seconds of a song that still renders. */
export const deckCanPlay = (deckId: DeckId, fileName: string): void => { for (const heard of earlyStarts) heard(deckId, fileName); };

/**
 * Settles as soon as deck `deckId` can play `fileName` (its deck state name): true once the deck holds the first
 * seconds of a song that still renders, else whatever `load` gives. A caller that starts the deck waits for this,
 * never for the whole render: a .dbx renders for minutes, and Mix Now waited all that time.
 */
export async function untilDeckCanPlay<T>(deckId: DeckId, fileName: string, load: Promise<T>): Promise<T | true> {
  let heard: (deck: DeckId, name: string) => void = () => {};
  const early = new Promise<true>((resolve) => { heard = (deck, name) => { if (deck === deckId && name === fileName) resolve(true); }; });
  earlyStarts.add(heard);
  try { return await Promise.race([load, early]); } finally { earlyStarts.delete(heard); }
}
