/**
 * Owner, 2026-12-23: a song with many effects was "still too heavy". Effects and drums rendered sound nobody could hear:
 * reverb tails below -100 dB, constant sources behind a fixed filter, drum voices a second after they had closed.
 * Each case checks that the work is gone, and that what is heard did not change.
 */
import { describe, it, expect, beforeAll, vi, afterEach } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

let Tone: typeof import('tone');
let lean: typeof import('@/engine/effects/leanReverb');
let audio: typeof import('@/utils/audio-context');

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  lean = await import('@/engine/effects/leanReverb');
  audio = await import('@/utils/audio-context');
}, 300000);
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const RATE = 48000;
const dB = (level: number) => 20 * Math.log10(Math.max(level, 1e-12));
const peak = (data: Float32Array) => data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/** A repeatable noise. */
function seededNoise(): () => number {
  let seed = 1;
  return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
}

/** Count the constant sources made on `raw`. */
function countConstants(raw: OfflineAudioContext): () => number {
  let made = 0;
  const make = raw.createConstantSource.bind(raw);
  Object.defineProperty(raw, 'createConstantSource', { value: () => { made++; return make(); } });
  return () => made;
}

async function inTone<T>(raw: OfflineAudioContext, act: () => Promise<T>): Promise<T> {
  const outer = Tone.getContext();
  Tone.setContext(new Tone.OfflineContext(raw));
  audio.setDevilboxAudioContext(raw as never);
  try { return await act(); } finally { Tone.setContext(outer); }
}

describe('a reverb', () => {
  async function through(response: AudioBuffer, normalize: boolean): Promise<Float32Array> {
    const ctx = new OfflineAudioContext(1, RATE * 7, RATE);
    const noise = ctx.createBuffer(1, RATE, RATE);
    const random = seededNoise();
    noise.getChannelData(0).forEach((_, i, d) => { d[i] = random() - 0.5; });
    const source = new AudioBufferSourceNode(ctx, { buffer: noise });
    const convolver = ctx.createConvolver();
    convolver.normalize = normalize;
    convolver.buffer = response;
    source.connect(convolver).connect(ctx.destination);
    source.start();
    return (await ctx.startRendering()).getChannelData(0);
  }

  it('drops the end of its response that nobody hears, and sounds the same', async () => {
    const ctx = new OfflineAudioContext(1, 1, RATE);
    const decay = 7;
    // The response of Tone.Reverb: noise under exponentialApproachValueAtTime(0, preDelay, decay).
    const whole = ctx.createBuffer(2, Math.ceil((decay + 0.01) * RATE), RATE);
    const random = seededNoise();
    const tau = Math.log(decay + 1) / Math.log(200);
    for (const c of [0, 1]) whole.getChannelData(c).forEach((_, i, d) => {
      const t = i / RATE - 0.01;
      d[i] = t < 0 ? 0 : (random() * 2 - 1) * Math.exp(-t / tau);
    });
    const cut = lean.audibleResponse(whole, lean.audibleReverbSeconds(decay, 0.01), (c, l, r) => ctx.createBuffer(c, l, r))!;
    expect(cut.length / whole.length).toBeLessThan(0.7);

    const before = await through(whole, true);
    const after = await through(cut, false);
    expect(peak(before)).toBeGreaterThan(0.001);
    const difference = dB(peak(before.map((v, i) => v - after[i])) / peak(before));
    expect(difference).toBeLessThan(-75);
  }, 60000);

  it('holds the short response once it is ready, and again after its decay is changed', async () => {
    const reverb = lean.createReverb({ decay: 7, preDelay: 0.01, wet: 1 });
    const seconds = () => (reverb as unknown as { _convolver: ConvolverNode })._convolver.buffer!.duration;
    expect(reverb).toBeInstanceOf(Tone.Reverb);
    await vi.waitFor(() => expect(seconds()).toBeCloseTo(lean.audibleReverbSeconds(7, 0.01), 2), { timeout: 20000 });
    reverb.decay = 5;
    await vi.waitFor(() => expect(seconds()).toBeCloseTo(lean.audibleReverbSeconds(5, 0.01), 2), { timeout: 20000 });
    expect(seconds()).toBeLessThan(5);
    reverb.dispose();
  }, 60000);

  it('keeps a short response whole', () => {
    expect(lean.audibleReverbSeconds(1.4, 0.01)).toBeCloseTo(1.41, 5);
  });
});

describe('tape saturation', () => {
  it('runs no constant sources for its tone filter', async () => {
    const { TapeSaturation } = await import('@/engine/effects/TapeSaturation');
    const count = async (build: () => unknown) => {
      const raw = new OfflineAudioContext(1, 128, RATE);
      const made = countConstants(raw);
      return inTone(raw, async () => { build(); return made(); });
    };
    const filter = await count(() => new Tone.Filter({ type: 'lowpass', frequency: 12000, rolloff: -12, Q: 0.7 }));
    expect(filter).toBeGreaterThan(0);
    expect(await count(() => new TapeSaturation())).toBeLessThan(filter);
  });

  it('has a tone filter that sounds as the one with constant sources did', async () => {
    const render = (make: () => InstanceType<typeof Tone.Filter> | InstanceType<typeof Tone.BiquadFilter>) => {
      const raw = new OfflineAudioContext(1, RATE / 4, RATE);
      return inTone(raw, async () => {
        const buffer = raw.createBuffer(1, RATE / 4, RATE);
        const random = seededNoise();
        buffer.getChannelData(0).forEach((_, i, d) => { d[i] = random() - 0.5; });
        const source = raw.createBufferSource();
        source.buffer = buffer;
        const filter = make();
        Tone.connect(source, filter);
        Tone.connect(filter, raw.destination);
        source.start();
        return (await raw.startRendering()).getChannelData(0);
      });
    };
    const before = await render(() => new Tone.Filter({ type: 'lowpass', frequency: 12000, rolloff: -12, Q: 0.7 }));
    const after = await render(() => new Tone.BiquadFilter({ type: 'lowpass', frequency: 12000, Q: 0.7 }));
    expect(peak(before)).toBeGreaterThan(0.1);
    expect(dB(peak(before.map((v, i) => v - after[i])))).toBeLessThan(-100);
  });
});

describe('the 808', () => {
  const DRUMS = ['kick', 'snare', 'closedHat', 'openHat', 'clap', 'rimshot', 'clave', 'cowbell', 'cymbal', 'maracas',
    'tomLow', 'tomMid', 'tomHigh', 'congaLow', 'congaMid', 'congaHigh'] as const;

  type Engine = { IO808Synth: typeof import('@/engine/io808/IO808Synth').IO808Synth };

  /** One hit at 0 s. `endless`: the sources never stop, so what the stop cuts off can be measured. */
  async function hit(engine: Engine, drum: typeof DRUMS[number], decay: number, endless = false) {
    vi.stubGlobal('setTimeout', () => 0); // the voice's clean-up runs on the app's clock, not on this render's
    vi.spyOn(Math, 'random').mockImplementation(seededNoise());
    const ctx = new OfflineAudioContext(1, RATE * 3, RATE);
    const stops: number[] = []; // per source; Infinity for one that is never told to stop
    let buffers = 0; // of noise: one second each
    const makers = ctx as unknown as Record<string, (...a: unknown[]) => { stop(t: number): void }>;
    for (const name of ['createOscillator', 'createBufferSource']) {
      const make = makers[name].bind(ctx);
      Object.defineProperty(ctx, name, { value: () => {
        const node = make();
        const index = stops.push(Infinity) - 1;
        const stop = node.stop.bind(node);
        Object.defineProperty(node, 'stop', { value: (t: number) => { stops[index] = t; if (!endless) stop(t); } });
        return node;
      } });
    }
    const createBuffer = ctx.createBuffer.bind(ctx);
    Object.defineProperty(ctx, 'createBuffer', { value: (c: number, l: number, r: number) => { if (l >= RATE) buffers++; return createBuffer(c, l, r); } });
    const synth = new engine.IO808Synth(ctx as unknown as AudioContext, ctx.destination);
    synth.trigger(drum, 0, { decay });
    const end = Math.max(...stops);
    const buffersOfOneHit = buffers;
    synth.trigger(drum, 2.9, { decay });
    const secondHitBuffers = buffers - buffersOfOneHit;
    vi.unstubAllGlobals();
    const sound = (await ctx.startRendering()).getChannelData(0).slice(0, 2.9 * RATE);
    vi.restoreAllMocks();
    return { sound, end, secondHitBuffers };
  }

  it.each(DRUMS)('%s ends when it is silent, and not before', async (drum) => {
    const engine = await import('@/engine/io808/IO808Synth');
    const played = await hit(engine, drum, 50);
    const endless = await hit(engine, drum, 50, true);
    expect(peak(played.sound)).toBeGreaterThan(0.01);
    const lost = dB(peak(endless.sound.map((v, i) => v - played.sound[i])) / peak(endless.sound));
    expect(lost).toBeLessThan(-55);
    expect(played.secondHitBuffers).toBe(0);
  }, 60000);

  it('a closed hat stops its oscillators within 0.2 s', async () => {
    expect((await hit(await import('@/engine/io808/IO808Synth'), 'closedHat', 50)).end).toBeLessThan(0.2);
  }, 60000);
});

describe('the dub move log', () => {
  it('does not meter a dub bus that is out of the graph, while the app sounds', async () => {
    vi.resetModules();
    vi.doMock('@/engine/audio/signalPresence', () => ({ isSounding: () => true, subscribeSounding: () => () => {} }));
    const { installMoveAudibilityLog } = await import('@/engine/dub/moveAudibilityLog');
    const ctx = new OfflineAudioContext(1, 128, RATE);
    const node = () => { const gain = ctx.createGain(); return { gain, connect: vi.spyOn(gain, 'connect') }; };
    const [input, ret, master] = [node(), node(), node()];
    let attached = false;
    vi.useFakeTimers();
    try {
      installMoveAudibilityLog({ input: input.gain, ret: ret.gain, master: master.gain, attached: () => attached });
      vi.advanceTimersByTime(200);
      expect(master.connect).toHaveBeenCalled();
      expect(input.connect).not.toHaveBeenCalled();
      expect(ret.connect).not.toHaveBeenCalled();
      attached = true;
      vi.advanceTimersByTime(100);
      expect(input.connect).toHaveBeenCalledTimes(1);
      expect(ret.connect).toHaveBeenCalledTimes(1);
    } finally {
      installMoveAudibilityLog(null);
      vi.useRealTimers();
      vi.doUnmock('@/engine/audio/signalPresence');
    }
  });
});
