/**
 * Same fault as wobbleBassIdleCostsNothing.test.ts: Dub Siren, Space Laser and Formant ran their whole graph from
 * creation, so a song with many of them overran the audio thread while nothing played. An idle instance must start no
 * sources and cost about nothing; its notes, tails and settings must be the same as before.
 * Real Tone rendered offline (no device is opened).
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

let Tone: typeof import('tone');
let factory: typeof import('@/engine/factories/CommunitySynthFactory');
let audio: typeof import('@/utils/audio-context');
let defaults: typeof import('@/types/instrument/defaults');

beforeAll(async () => {
  installRealWebAudio();
  // node-web-audio-api runs setTargetAtTime up to 3.4e38 once it has settled (a bare GainNode shows it), which makes the
  // siren NaN. Only the siren's gate uses a 2 ms constant, always between 0 and 1: give it a ramp of the same length.
  const approach = AudioParam.prototype.setTargetAtTime;
  AudioParam.prototype.setTargetAtTime = function (value, time, constant) {
    if (constant !== 0.002) return approach.call(this, value, time, constant);
    return this.setValueAtTime(1 - value, time).linearRampToValueAtTime(value, time + 0.006);
  };
  Tone = await import('tone');
  factory = await import('@/engine/factories/CommunitySynthFactory');
  audio = await import('@/utils/audio-context');
  defaults = await import('@/types/instrument/defaults');
}, 300000);

const RATE = 48000;

interface Instance {
  output?: AudioNode;
  ready?: Promise<void>;
  connect?: (d: unknown) => void;
  applyConfig: (config: unknown) => void;
  dispose: () => void;
}
interface Kind {
  create: (config?: unknown) => Instance;
  attack: (s: Instance, time: number) => void;
  release: (s: Instance, time: number) => void;
  /** RMS every sounding note exceeds: the Space Laser is a short quiet zap. */
  audible: number;
  /** Settings with every random or long tail off, and a second set that sounds different. */
  configA: () => unknown;
  configB: () => unknown;
}
type NoteFirst = { triggerAttack(n: string, t: number, v: number): void; triggerRelease(n: string, t: number): void };
const noteFirst = {
  attack: (s: Instance, t: number) => (s as unknown as NoteFirst).triggerAttack('A3', t, 1),
  release: (s: Instance, t: number) => (s as unknown as NoteFirst).triggerRelease('A3', t),
};

const dry = <T extends { delay: object; reverb: object }>(config: T) =>
  ({ ...config, delay: { ...config.delay, enabled: false }, reverb: { ...config.reverb, enabled: false } });

/** Noise starts at a random place in its buffer, so two renders of it never match sample for sample. */
const laser = (settings: object = {}) =>
  ({ ...dry(defaults.DEFAULT_SPACE_LASER), noise: { ...defaults.DEFAULT_SPACE_LASER.noise, amount: 0 }, ...settings });

const KINDS: Record<string, Kind> = {
  DubSiren: {
    ...noteFirst,
    create: (dubSiren) => factory.createDubSiren({ id: 1, synthType: 'DubSiren', dubSiren } as never) as unknown as Instance,
    release: (s, t) => (s as unknown as { triggerRelease(t: number): void }).triggerRelease(t),
    audible: 0.01,
    configA: () => dry(defaults.DEFAULT_DUB_SIREN),
    configB: () => ({ ...dry(defaults.DEFAULT_DUB_SIREN), oscillator: { type: 'square', frequency: 300 }, lfo: { enabled: true, type: 'sine', rate: 7, depth: 60 } }),
  },
  SpaceLaser: {
    ...noteFirst,
    create: (spaceLaser) => factory.createSpaceLaser({ id: 1, synthType: 'SpaceLaser', spaceLaser } as never) as unknown as Instance,
    audible: 0.002,
    configA: () => laser(),
    configB: () => laser({ fm: { amount: 10, ratio: 1 }, filter: { type: 'lowpass', cutoff: 900, resonance: 10 } }),
  },
  FormantSynth: {
    ...noteFirst,
    create: (formantSynth) => factory.createFormantSynth({ id: 1, synthType: 'FormantSynth', formantSynth } as never) as unknown as Instance,
    audible: 0.01,
    configA: () => defaults.DEFAULT_FORMANT_SYNTH,
    configB: () => ({ ...defaults.DEFAULT_FORMANT_SYNTH, vowel: 'I' }),
  },
};

type At = (time: number, act: () => void) => void;

/** Renders `seconds` of audio on a native offline context, which is what the synths' native outputs need. */
async function render(seconds: number, setup: (at: At, count: () => number) => Instance[], asLive = false) {
  const raw = new OfflineAudioContext(1, Math.round(seconds * RATE), RATE);
  let sources = 0;
  for (const name of ['createOscillator', 'createConstantSource', 'createBufferSource'] as const) {
    const make = raw[name].bind(raw) as () => AudioNode;
    Object.defineProperty(raw, name, { value: () => { sources++; return make(); } });
  }
  const ctx = new Tone.OfflineContext(raw);
  // The synths never sleep in an offline render (export); asLive lets them sleep here as they do in the app.
  if (asLive) Object.defineProperty(ctx, 'isOffline', { value: false });
  const outer = Tone.getContext();
  Tone.setContext(ctx);
  audio.setDevilboxAudioContext(raw as never);
  try {
    const all = setup((time, act) => ctx.setTimeout(act, time), () => sources);
    all.forEach((s) => (s.connect ? s.connect(Tone.getDestination()) : Tone.connect(s.output!, Tone.getDestination())));
    await Promise.all(all.map((s) => s.ready));
    const started = performance.now();
    const data = (await ctx.render()).getChannelData(0) as Float32Array;
    const ms = performance.now() - started;
    const rms = (from: number, to: number) => {
      const part = data.subarray(Math.floor(from * RATE), Math.floor(to * RATE));
      return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
    };
    return { data, ms, rms };
  } finally {
    Tone.setContext(outer);
  }
}

describe.each(Object.keys(KINDS))('%s idle cost', (name) => {
  const kind = KINDS[name];

  it('renders 40 idle instances about as fast as none', async () => {
    const idle = async (count: number, seconds: number) =>
      (await render(seconds, () => Array.from({ length: count }, () => kind.create()))).ms;
    await idle(1, 0.2); // warm the module graph and the JIT
    const [none, one, forty] = [await idle(0, 4), await idle(1, 4), await idle(40, 4)];
    console.log(`[idle] ${name}: 0 / 1 / 40 idle instances ${none.toFixed(0)} / ${one.toFixed(0)} / ${forty.toFixed(0)} ms (4 s at 48 kHz)`);
    expect(forty).toBeLessThan(none + 150);
  }, 120000);

  it('starts no sources while idle', async () => {
    let made = -1;
    await render(0.1, (_at, count) => {
      const before = count();
      const s = kind.create();
      s.applyConfig(kind.configB());
      made = count() - before;
      return [s];
    });
    expect(made).toBe(0);
  }, 120000);

  it('sounds a note after idle and stops after its release', async () => {
    const { rms } = await render(2.5, (at) => {
      const s = kind.create(kind.configA());
      at(0.95, () => kind.attack(s, 1));
      at(1.25, () => kind.release(s, 1.3));
      return [s];
    });
    expect(rms(0.1, 0.95)).toBeLessThan(1e-4);
    expect(rms(1.01, 1.15)).toBeGreaterThan(kind.audible);
    expect(rms(2.2, 2.5)).toBeLessThan(1e-4);
  }, 120000);

  // Offline, every timer runs before audio is rendered, so a silent first note proves that its graph was disposed.
  it('drops the graph after the tail, and an edit made while idle is heard on the next note', async () => {
    const second = (config: () => unknown, edit?: () => unknown) => render(3.5, (at) => {
      const s = kind.create(config());
      if (edit) {
        at(0.15, () => kind.attack(s, 0.2));
        at(0.35, () => kind.release(s, 0.4));
        at(2, () => s.applyConfig(edit()));
      }
      at(2.95, () => kind.attack(s, 3));
      return [s];
    }, true);
    const edited = await second(kind.configA, kind.configB);
    const freshB = await second(kind.configB);
    const freshA = await second(kind.configA);
    const difference = (a: Float32Array, b: Float32Array) => {
      let max = 0;
      for (let i = Math.floor(2.9 * RATE); i < 3.12 * RATE; i++) max = Math.max(max, Math.abs(a[i] - b[i]));
      return max;
    };
    expect(edited.rms(0.21, 0.4)).toBeLessThan(1e-4);
    if (name !== 'SpaceLaser') expect(edited.rms(3.05, 3.4)).toBeGreaterThan(kind.audible);
    expect(edited.rms(3.01, 3.12)).toBeGreaterThan(kind.audible);
    expect(difference(edited.data, freshB.data)).toBeLessThan(1e-3);
    expect(difference(freshA.data, freshB.data)).toBeGreaterThan(0.02);
  }, 120000);

  it('keeps a retriggered note alive through the tail of the one before', async () => {
    const { rms } = await render(name === 'SpaceLaser' ? 0.6 : 3, (at) => {
      const s = kind.create(kind.configA());
      at(0.15, () => kind.attack(s, 0.2));
      at(0.25, () => kind.release(s, 0.3));
      at(0.35, () => kind.attack(s, 0.4));
      return [s];
    }, true);
    expect(rms(0.21, 0.3)).toBeGreaterThan(kind.audible);
    expect(rms(0.41, 0.5)).toBeGreaterThan(kind.audible);
    if (name !== 'SpaceLaser') expect(rms(2.5, 3)).toBeGreaterThan(kind.audible); // still held
  }, 120000);

  it('can be disposed while a note sounds', async () => {
    const { rms } = await render(1.5, (at) => {
      const s = kind.create();
      at(0.15, () => kind.attack(s, 0.2));
      at(0.5, () => { s.dispose(); kind.release(s, 0.6); });
      return [s];
    }, true);
    expect(rms(1, 1.5)).toBeLessThan(1e-4);
  }, 120000);
});

describe('delay and reverb tails', () => {
  it.each(['DubSiren', 'SpaceLaser'])('%s stays awake until its echoes have faded', async (name) => {
    const kind = KINDS[name];
    const { rms } = await render(2, (at) => {
      const s = kind.create();
      at(0.15, () => kind.attack(s, 0.2));
      at(0.35, () => kind.release(s, 0.4));
      return [s];
    }, true);
    expect(rms(1.3, 1.9)).toBeGreaterThan(1e-4);
  }, 120000);
});

// The noise source was created at -Infinity dB and nothing raised it, so Noise Amount never made a sound.
describe('Space Laser noise', () => {
  it('is heard during the shot, follows Noise Amount, and is silent after the shot', async () => {
    // Noise starts at a random point between two samples, and the interpolation there takes up to 3 dB off its
    // treble: the same random numbers for every shot give every shot the same start.
    const shot = async (amount: number) => {
      let seed = 1;
      const random = vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
      try {
        return await render(1.5, (at) => {
          const s = KINDS.SpaceLaser.create(laser({
            noise: { amount, type: 'white' },
            laser: { startFreq: 200, endFreq: 100, sweepTime: 300, sweepCurve: 'linear' },
            fm: { amount: 0, ratio: 1 },
            filter: { type: 'highpass', cutoff: 6000, resonance: 10 }, // far above the tone, so only noise is left
          }));
          at(0.15, () => KINDS.SpaceLaser.attack(s, 0.2));
          return [s];
        });
      } finally {
        random.mockRestore();
      }
    };
    const [none, half, full] = [await shot(0), await shot(50), await shot(100)];
    const level = (r: typeof none) => r.rms(0.21, 0.35);
    expect(level(full)).toBeGreaterThan(0.01);
    expect(level(full)).toBeGreaterThan(10 * level(none));
    expect(level(full) / level(half)).toBeCloseTo(2, 1);
    expect(full.rms(0.8, 1.5)).toBeLessThan(1e-4); // the graph is still awake here, only the envelope closes it
  }, 120000);
});
