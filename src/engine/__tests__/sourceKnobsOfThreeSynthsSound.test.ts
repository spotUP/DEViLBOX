/**
 * Regression: the ChipSynth sample rate, the PWMSynth oscillators and detune, and the StringMachine sections turned on
 * the panel and changed nothing; so did twenty knobs of PolySynth, PWMSynth, FormantSynth, Wavetable and ChipSynth
 * (second half of this file). Each is compared at two values, in the build and in the middle of a held note (real
 * Tone and real worklets, rendered offline, no device opened).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { resolveObjectURL } from 'node:buffer';
import { installRealWebAudio, resolveWorkletsFromPublic } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@/types/instrument';

let Tone: typeof import('tone');
let factory: typeof import('../factories/ToneJSSynthFactory');
let community: typeof import('../factories/CommunitySynthFactory');
let defaults: typeof import('@/types/instrument/defaults');

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  // standardized-audio-context fetches the worklet Blob URLs, which node's fetch cannot resolve.
  const fetchBlob = (async (input: RequestInfo | URL) => {
    const blob = resolveObjectURL(String(input));
    if (!blob) throw new Error(`unknown blob ${String(input)}`);
    return new Response(await blob.text(), { status: 200, headers: { 'content-type': 'text/javascript' } });
  }) as typeof fetch;
  globalThis.fetch = fetchBlob;
  window.fetch = fetchBlob;
  (globalThis as unknown as Record<string, unknown>).isSecureContext = true;
  Tone = await import('tone');
  factory = await import('../factories/ToneJSSynthFactory');
  community = await import('../factories/CommunitySynthFactory');
  defaults = await import('@/types/instrument/defaults');
}, 300000);

interface Live {
  connect(to: unknown): void;
  triggerAttack(note: string, time: number, velocity: number): void;
  triggerRelease(note: string, time: number): void;
  applyConfig(block: unknown): void;
}

const SYNTHS = {
  ChipSynth: { key: 'chipSynth', create: () => factory.createChipSynth, block: () => defaults.DEFAULT_CHIP_SYNTH },
  PWMSynth: { key: 'pwmSynth', create: () => factory.createPWMSynth, block: () => defaults.DEFAULT_PWM_SYNTH },
  StringMachine: { key: 'stringMachine', create: () => factory.createStringMachine, block: () => defaults.DEFAULT_STRING_MACHINE },
  FormantSynth: { key: 'formantSynth', create: () => community.createFormantSynth, block: () => defaults.DEFAULT_FORMANT_SYNTH },
} as const;
type SynthType = keyof typeof SYNTHS;

const EDIT_AT = 0.6;
const RATE = 44100;

/** A3 from 0.05 to 1.0 s; `edit` reaches the synth at 0.6 s, while the note is held, or before an E4 at 0.65 s (`next`). */
async function render(type: SynthType, turned: object = {}, edit?: object, next = false): Promise<Float32Array> {
  const { key, create, block } = SYNTHS[type];
  const start = { ...block(), ...turned };
  const buffer = await Tone.Offline((context) => {
    const synth = create()({ id: 1, name: 't', synthType: type, volume: -6, [key]: start } as unknown as InstrumentConfig) as unknown as Live;
    synth.connect(Tone.getDestination());
    synth.triggerAttack('A3', 0.05, 1);
    synth.triggerRelease('A3', next ? EDIT_AT : 1);
    if (edit) {
      context.setTimeout(() => {
        synth.applyConfig({ ...start, ...edit });
        if (!next) return;
        synth.triggerAttack('E4', 0.65, 1);
        synth.triggerRelease('E4', 1);
      }, EDIT_AT);
    }
  }, 1.2, 1, RATE);
  return buffer.getChannelData(0).slice();
}

const energy = (a: Float32Array): number => a.reduce((sum, v) => sum + v * v, 0);
/** Energy of the difference over the energy of the first. */
function change(a: Float32Array, b: Float32Array): number {
  expect(energy(a)).toBeGreaterThan(1e-3);
  return energy(a.map((v, i) => v - b[i])) / energy(a);
}

const strings = (sections: object) => ({ sections: { violin: 0, viola: 0, cello: 0, bass: 0, ...sections } });
const cases: Array<[string, SynthType, object, object]> = [
  ['ChipSynth sample rate', 'ChipSynth', { sampleRate: 44100 }, { sampleRate: 6000 }],
  ['PWMSynth oscillators', 'PWMSynth', { oscillators: 1 }, { oscillators: 3 }],
  ['PWMSynth oscillators, narrow pulse', 'PWMSynth', { oscillators: 3, pulseWidth: 20 }, { oscillators: 1 }],
  ['PWMSynth detune', 'PWMSynth', { detune: 0 }, { detune: 40 }],
  ['StringMachine violin', 'StringMachine', strings({ viola: 100 }), strings({ viola: 100, violin: 100 })],
  ['StringMachine viola', 'StringMachine', strings({ violin: 100 }), strings({ violin: 100, viola: 100 })],
  ['StringMachine cello', 'StringMachine', strings({ violin: 100 }), strings({ violin: 100, cello: 100 })],
  ['StringMachine bass', 'StringMachine', strings({ violin: 100 }), strings({ violin: 100, bass: 100 })],
  // 2026-12-26: in the config and in every preset, and no code read it. (String Machine `ensemble.voices` is still unread:
  // two repairs changed the level of the passed presets by up to 4 dB, thoughts/spot/reports/presetsofts4-2026-12-26.md.)
  ['FormantSynth pulse width', 'FormantSynth', { oscillator: { type: 'square', pulseWidth: 50 } }, { oscillator: { type: 'square', pulseWidth: 12 } }],
];

describe('a source knob is heard', () => {
  for (const [name, type, from, to] of cases) {
    it(name, async () => {
      const plain = await render(type, from);
      expect(change(plain, await render(type, { ...from, ...to }))).toBeGreaterThan(0.02);
      // The offline context runs its timers before it renders, so only the sound after the edit is compared.
      const live = await render(type, from, to);
      const split = Math.floor((EDIT_AT - 0.05) * RATE);
      expect(change(plain.subarray(split), live.subarray(split))).toBeGreaterThan(0.02);
      // A layer added while the note is held ends with it.
      expect(energy(live.subarray(-1000))).toBeLessThan(energy(live.subarray(split, split + 1000)));
    }, 60000);
  }
});

it('ChipSynth sample rate, noise', async () => {
  // White noise differs on every render, so its share of fast change is compared, not its samples.
  const brightness = (a: Float32Array) => energy(a.map((v, i) => v - (a[i - 1] ?? 0))) / energy(a);
  const noise = { channel: 'noise', envelope: { attack: 1, decay: 100, sustain: 80, release: 50 }, sampleRate: 44100 };
  const split = Math.floor((EDIT_AT - 0.05) * RATE);
  const full = brightness((await render('ChipSynth', noise)).subarray(split));
  expect(brightness(await render('ChipSynth', { ...noise, sampleRate: 4000 }))).toBeLessThan(full / 2);
  expect(brightness((await render('ChipSynth', noise, { sampleRate: 4000 })).subarray(split))).toBeLessThan(full / 2);
}, 60000);

it('a slow sample rate holds each sample', async () => {
  const { createSampleHold } = await import('../tone/sampleHold');
  const buffer = await Tone.Offline(() => {
    const hold = createSampleHold(RATE / 10).toDestination();
    new Tone.Oscillator(100, 'sine').connect(hold).start(0);
  }, 0.1, 1, RATE);
  const out = buffer.getChannelData(0);
  let steps = 0;
  for (let i = 1001; i < 2001; i++) if (out[i] !== out[i - 1]) steps++;
  expect(steps).toBeGreaterThan(95);
  expect(steps).toBeLessThan(105);
});

it('the level stays put when the oscillator count or the default string mix changes', async () => {
  const db = (a: Float32Array, b: Float32Array) => 10 * Math.log10(energy(a) / energy(b));
  const one = await render('PWMSynth', { oscillators: 1 });
  for (const oscillators of [2, 3]) expect(Math.abs(db(await render('PWMSynth', { oscillators }), one))).toBeLessThan(2);
  const violin = await render('StringMachine', strings({ violin: 100 }));
  expect(Math.abs(db(await render('StringMachine'), violin))).toBeLessThan(1);
});

// ── The twenty knobs nothing read ────────────────────────────────────────────

const part = (a: Float32Array, from: number, to: number) => a.subarray(Math.floor(from * RATE), Math.floor(to * RATE));
const amp = { attack: 5, decay: 100, sustain: 100, release: 1000 };
const pwm = (filter: object, filterEnvelope: object = {}) => ({
  envelope: amp,
  filter: { type: 'lowpass', cutoff: 500, resonance: 20, envelopeAmount: 0, keyTracking: 0, ...filter },
  filterEnvelope: { attack: 10, decay: 200, sustain: 50, release: 100, ...filterEnvelope },
});
const open = { envelopeAmount: 80 };
const formant = (formants: object) => ({ formants: { f1: 800, f2: 1200, f3: 2500, bandwidth: 100, ...formants } });
const morph = (rate: number) => ({ vowelMorph: { target: 'I', amount: 100, mode: 'lfo', rate } });
const vibrato = (delay: number) => ({ channel: 'pulse1', envelope: amp, vibrato: { speed: 6, depth: 100, delay } });

/** Name, synth, the knob at two places, the seconds in which it is heard, and whether the held or the next note takes it. */
const unread: Array<[string, SynthType, object, object, [number, number], 'held' | 'next']> = [
  ['PWMSynth filter envelope amount', 'PWMSynth', pwm({}), pwm(open), [0.7, 1], 'held'],
  ['PWMSynth key tracking', 'PWMSynth', pwm({}), pwm({ keyTracking: 100 }), [0.7, 1], 'held'],
  ['PWMSynth filter attack', 'PWMSynth', pwm(open), pwm(open, { attack: 1000 }), [0.05, 1], 'next'],
  ['PWMSynth filter decay', 'PWMSynth', pwm(open), pwm(open, { decay: 2000 }), [0.05, 1], 'next'],
  ['PWMSynth filter sustain', 'PWMSynth', pwm(open), pwm(open, { sustain: 0 }), [0.05, 1], 'next'],
  ['PWMSynth filter release', 'PWMSynth', pwm(open), pwm(open, { release: 2000 }), [1.02, 1.2], 'next'],
  ['FormantSynth F1', 'FormantSynth', formant({}), formant({ f1: 300 }), [0.7, 1], 'held'],
  ['FormantSynth F2', 'FormantSynth', formant({}), formant({ f2: 2900 }), [0.7, 1], 'held'],
  ['FormantSynth F3', 'FormantSynth', formant({}), formant({ f3: 1600 }), [0.7, 1], 'held'],
  ['FormantSynth bandwidth', 'FormantSynth', formant({ bandwidth: 50 }), formant({ bandwidth: 200 }), [0.7, 1], 'held'],
  ['FormantSynth brightness', 'FormantSynth', { brightness: 0 }, { brightness: 100 }, [0.7, 1], 'held'],
  ['FormantSynth morph rate', 'FormantSynth', morph(0.2), morph(5), [0.7, 1], 'held'],
  ['ChipSynth vibrato delay', 'ChipSynth', vibrato(0), vibrato(900), [0.65, 0.9], 'held'],
];

describe('a knob nothing read is heard', () => {
  for (const [name, type, from, to, [start, end], when] of unread) {
    it(name, async () => {
      const again = when === 'next';
      const plain = part(await render(type, from, {}, again), start, end);
      expect(change(plain, part(await render(type, to, {}, again), start, end))).toBeGreaterThan(0.02);
      expect(change(plain, part(await render(type, from, to, again), start, end))).toBeGreaterThan(0.02);
    }, 60000);
  }

  it('the vibrato comes in after its delay', async () => {
    const still = await render('ChipSynth', { ...vibrato(0), vibrato: { speed: 6, depth: 0, delay: 0 } });
    const late = await render('ChipSynth', vibrato(500));
    expect(change(part(late, 0.6, 0.95), part(still, 0.6, 0.95))).toBeGreaterThan(0.02);
    const steady = (a: Float32Array) => { // cycles of A3 stay equally long until the vibrato starts
      const ups: number[] = [];
      for (let i = 1; i < a.length; i++) if (a[i - 1] < 0 && a[i] >= 0) ups.push(i);
      const gaps = ups.slice(1).map((v, i) => v - ups[i]);
      return Math.max(...gaps) - Math.min(...gaps);
    };
    expect(steady(part(late, 0.2, 0.5))).toBeLessThanOrEqual(steady(part(still, 0.2, 0.5)) + 1);
  }, 60000);
});

describe('PolySynth', () => {
  /** C4, then C5 at 0.5 s until 0.9 s; `edited` reaches the synth at 0.45 s. */
  async function play(config: object, edited?: object): Promise<Float32Array> {
    const { applyToneConfig } = await import('../tone/SynthParameterUpdates');
    const of = (c: object) => ({ id: 1, name: 't', synthType: 'PolySynth', volume: -6, ...c }) as unknown as InstrumentConfig;
    const buffer = await Tone.Offline((context) => {
      const synth = factory.createPolySynth(of(config)) as unknown as Live;
      synth.connect(Tone.getDestination());
      synth.triggerAttack('C4', 0.05, 1);
      synth.triggerRelease('C4', 0.4);
      context.setTimeout(() => {
        if (edited) applyToneConfig(synth, of(edited));
        synth.triggerAttack('C5', 0.5, 1);
        synth.triggerRelease('C5', 0.9);
      }, 0.45);
    }, 1.2, 1, RATE);
    return buffer.getChannelData(0).slice();
  }
  const base = () => ({ envelope: { attack: 10, decay: 200, sustain: 50, release: 30 }, polySynth: { ...defaults.DEFAULT_POLYSYNTH, portamento: 0 } });

  it('portamento slides from the note before', async () => {
    const plain = await play(base());
    const slow = { ...base(), polySynth: { ...base().polySynth, portamento: 300 } };
    for (const slid of [await play(slow), await play(base(), slow)]) {
      expect(change(part(plain, 0.05, 0.4), part(slid, 0.05, 0.4))).toBeLessThan(1e-6);
      expect(change(part(plain, 0.5, 0.7), part(slid, 0.5, 0.7))).toBeGreaterThan(0.1);
      const crossings = (a: Float32Array) => a.reduce((n, v, i) => n + (i > 0 && a[i - 1] < 0 && v >= 0 ? 1 : 0), 0);
      expect(crossings(part(slid, 0.5, 0.6))).toBeLessThan(crossings(part(plain, 0.5, 0.6)));
      expect(Math.abs(crossings(part(slid, 0.82, 0.9)) - crossings(part(plain, 0.82, 0.9)))).toBeLessThanOrEqual(1);
    }
  }, 60000);

  it('every envelope knob of the panel writes the envelope the voices play', async () => {
    const { POLY_SYNTH_LAYOUT } = await import('@/constants/synthLayouts/polySynth');
    const keys = JSON.stringify(POLY_SYNTH_LAYOUT).match(/"key":"[^"]*envelope\.\w+"/g)!.map((k) => k.slice(7, -1));
    expect(keys).toHaveLength(4);
    const plain = await play(base());
    for (const key of keys) {
      const name = key.split('.')[1];
      const turn = { [name]: name === 'sustain' ? 100 : 900 };
      const at = key.startsWith('~') ? { ...base(), envelope: { ...base().envelope, ...turn } }
        : { ...base(), polySynth: { ...base().polySynth, envelope: { ...base().polySynth.envelope, ...turn } } };
      expect(change(plain, await play(at)), key).toBeGreaterThan(0.02);
      expect(change(part(plain, 0.5, 1.2), part(await play(base(), at), 0.5, 1.2)), key).toBeGreaterThan(0.02);
    }
  }, 120000);
});

describe('Wavetable', () => {
  type Keys = Pick<import('../WavetableSynth').WavetableSynth, 'triggerAttack' | 'triggerRelease' | 'triggerAttackRelease'>;
  /** A3 held from 0.05 s; `edit` at 0.6 s. The synth is native Web Audio, so it gets the offline context itself. */
  async function play(turned: object, edit?: object, keys = (synth: Keys): void => synth.triggerAttack('A3', 0.05, 1)): Promise<Float32Array> {
    const { setDevilboxAudioContext } = await import('@/utils/audio-context');
    const { WavetableSynth } = await import('../WavetableSynth');
    const context = new OfflineAudioContext(1, Math.floor(1.2 * RATE), RATE);
    setDevilboxAudioContext(context as unknown as AudioContext);
    const synth = new WavetableSynth({ ...defaults.DEFAULT_WAVETABLE, wavetableId: 'analog-sweep', morphPosition: 50, ...turned } as never);
    synth.output.connect(context.destination);
    keys(synth);
    if (edit) void context.suspend(EDIT_AT).then(() => { synth.applyConfig(edit); return context.resume(); });
    return (await context.startRendering()).getChannelData(0).slice();
  }
  const lfo = { morphModSource: 'lfo', morphModAmount: 100, morphLFORate: 1 };
  const contour = { morphPosition: 0, morphModSource: 'envelope', morphModAmount: 100 };
  for (const [name, from, to] of [
    ['morph amount, LFO', { ...lfo, morphModAmount: 0 }, { morphModAmount: 100 }],
    ['morph amount, envelope', { ...contour, morphModAmount: 0 }, { morphModAmount: 100 }],
    ['morph LFO rate', lfo, { morphLFORate: 7 }],
    ['morph position under the LFO', { ...lfo, morphModAmount: 20 }, { morphPosition: 0 }],
  ] as const) {
    it(name, async () => {
      const plain = part(await play(from), 0.7, 1.2);
      expect(change(plain, part(await play({ ...from, ...to }), 0.7, 1.2))).toBeGreaterThan(0.005);
      expect(change(plain, part(await play(from, to), 0.7, 1.2))).toBeGreaterThan(0.005);
    }, 60000);
  }

  it('a moving table with no amount plays the still sound', async () => {
    const level = (a: Float32Array) => 10 * Math.log10(energy(a));
    for (const morphPosition of [0, 40, 50, 66, 100]) {
      const still = level(await play({ morphPosition }));
      expect(Math.abs(level(await play({ ...lfo, morphModAmount: 0, morphPosition })) - still), `at ${morphPosition}`).toBeLessThan(0.5);
    }
  }, 60000);

  it('a note scheduled ahead fades out over its release, also from the middle of its attack', async () => {
    const env = { attack: 5, decay: 100, sustain: 100, release: 400 };
    for (const envelope of [env, { ...env, attack: 1000 }]) for (const source of [{}, contour]) {
      const out = await play({ ...source, envelope }, undefined, (synth) => synth.triggerAttackRelease('A3', 0.4, 0.05, 1));
      const held = energy(part(out, 0.4, 0.45));
      const fading = energy(part(out, 0.5, 0.55)); // still sounding; the envelope morph changes the wave too, so the share varies
      expect(fading / held).toBeGreaterThan(0.1);
      expect(fading / held).toBeLessThan(1);
      expect(energy(part(out, 0.9, 1.2))).toBeLessThan(held * 1e-3);
    }
  }, 60000);

  it('the same key pressed twice leaves no note behind', async () => {
    const out = await play({}, undefined, (synth) => {
      synth.triggerAttack('A3', 0.05, 1);
      synth.triggerAttack('A3', 0.3, 1);
      synth.triggerRelease('A3', 0.6);
    });
    expect(energy(part(out, 0.4, 0.5))).toBeGreaterThan(1);
    expect(energy(part(out, 0.9, 1.2))).toBeLessThan(1e-4);
  }, 60000);
});
