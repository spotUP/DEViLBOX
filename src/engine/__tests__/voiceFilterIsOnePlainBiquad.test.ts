/**
 * EFFECT-CHAIN-COST 2026-12-29: every note built a Tone.Filter for its voice: one biquad behind two gains, with
 * four Tone signals (constant sources that render every block) on its settings. The filter stands open at 20 kHz
 * unless an IT module moves it. It is one plain BiquadFilterNode now. The sound must be the same samples: with the
 * filter at rest, and with the IT cutoff, resonance and bypass commands moving it.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

let Tone: typeof import('tone');
let routing: typeof import('@engine/tone/ChannelRouting');

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  routing = await import('@engine/tone/ChannelRouting');
}, 300_000);

const RATE = 48000;
const SECONDS = 1;

/** The moves ChannelRouting makes on a voice filter: IT cutoff (Zxx), resonance (Z8x), the bypass value, a filter envelope step. */
const MOVES: Array<{ at: number; hz?: number; q?: number }> = [
  { at: 0.2, hz: 100 * Math.pow(100, 64 / 127) },
  { at: 0.3, q: (90 / 127) * (90 / 127) * 25 },
  { at: 0.5, hz: 100 * Math.pow(100, 20 / 127) },
  { at: 0.7, hz: 24000, q: 0 },
  { at: 0.8, hz: 3000 },
];

function noise(ctx: OfflineAudioContext): AudioBufferSourceNode {
  const buffer = ctx.createBuffer(2, RATE * SECONDS, RATE);
  let seed = 7;
  for (const c of [0, 1]) buffer.getChannelData(c).forEach((_, i, d) => { seed = (seed * 16807) % 2147483647; d[i] = seed / 2147483647 - 0.5; });
  const source = new AudioBufferSourceNode(ctx, { buffer });
  source.start();
  return source;
}

async function render(kind: 'tone filter' | 'plain biquad', moves: typeof MOVES, count?: { constants: number }): Promise<[Float32Array, Float32Array]> {
  const raw = new OfflineAudioContext(2, RATE * SECONDS, RATE);
  if (count) {
    const make = raw.createConstantSource.bind(raw);
    Object.defineProperty(raw, 'createConstantSource', { value: () => { count.constants++; return make(); } });
  }
  const outer = Tone.getContext();
  Tone.setContext(new Tone.OfflineContext(raw as unknown as OfflineAudioContext));
  try {
    // The voice chain of createVoice: gain -> filter -> panner.
    const gain = new Tone.Gain(1);
    const panner = new Tone.Panner({ pan: 0, channelCount: 2 });
    Tone.connect(noise(raw), gain);
    Tone.connect(panner, raw.destination);
    if (kind === 'tone filter') {
      const filter = new Tone.Filter({ type: 'lowpass', frequency: 20000, Q: 0, rolloff: -12 });
      gain.connect(filter);
      filter.connect(panner);
      for (const m of moves) {
        if (m.hz !== undefined) filter.frequency.setValueAtTime(m.hz, m.at);
        if (m.q !== undefined) filter.Q.setValueAtTime(m.q, m.at);
      }
    } else {
      const filter = routing.createVoiceBiquad(raw);
      gain.connect(filter);
      Tone.connect(filter, panner);
      for (const m of moves) {
        if (m.hz !== undefined) routing.setVoiceCutoff(filter, m.hz, m.at);
        if (m.q !== undefined) filter.Q.setValueAtTime(m.q, m.at);
      }
    }
    const out = await raw.startRendering();
    return [out.getChannelData(0).slice(), out.getChannelData(1).slice()];
  } finally {
    Tone.setContext(outer);
  }
}

function largestDifference(a: [Float32Array, Float32Array], b: [Float32Array, Float32Array]): { largest: number; peak: number } {
  let largest = 0, peak = 0;
  for (const c of [0, 1] as const) for (let i = 0; i < a[c].length; i++) {
    largest = Math.max(largest, Math.abs(a[c][i] - b[c][i]));
    peak = Math.max(peak, Math.abs(a[c][i]));
  }
  return { largest, peak };
}

describe('the filter of a voice', () => {
  it('is one biquad and no constant source', async () => {
    const old = { constants: 0 }, now = { constants: 0 };
    await render('tone filter', [], old);
    await render('plain biquad', [], now);
    expect(old.constants, 'the Tone.Filter it replaced ran four signals').toBe(4);
    expect(now.constants).toBe(0);
    const raw = new OfflineAudioContext(2, 128, RATE);
    const filter = routing.createVoiceBiquad(raw);
    expect(filter).toBeInstanceOf(BiquadFilterNode);
    expect([filter.type, filter.frequency.value, filter.Q.value]).toEqual(['lowpass', 20000, 0]);
    expect(routing.isBiquadVoiceFilter(filter)).toBe(true);
  });

  it('at rest sounds sample for sample like the Tone.Filter it replaced', async () => {
    const { largest, peak } = largestDifference(await render('tone filter', []), await render('plain biquad', []));
    console.info(`voice filter at rest: largest difference ${largest} at a peak of ${peak}`);
    expect(peak).toBeGreaterThan(0.1);
    expect(largest).toBe(0);
  });

  it('moved by IT cutoff, resonance and bypass commands sounds sample for sample the same', async () => {
    const { largest, peak } = largestDifference(await render('tone filter', MOVES), await render('plain biquad', MOVES));
    console.info(`voice filter moved: largest difference ${largest} at a peak of ${peak}`);
    expect(peak).toBeGreaterThan(0.1);
    expect(largest).toBe(0);
  });

  it('takes a cutoff above half the sample rate as half the sample rate, as the signal-fed biquad did', () => {
    const raw = new OfflineAudioContext(2, 128, 44100);
    const filter = routing.createVoiceBiquad(raw);
    expect(filter.frequency.value).toBe(20000);
    const set = (hz: number) => { routing.setVoiceCutoff(filter, hz, 0); };
    expect(() => set(24000)).not.toThrow();
    const low = new OfflineAudioContext(2, 128, 32000);
    expect(routing.createVoiceBiquad(low).frequency.value).toBe(16000);
  });
});
