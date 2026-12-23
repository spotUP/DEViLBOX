/**
 * Regression: the ChipSynth sample rate, the PWMSynth oscillators and detune, and the StringMachine sections turned on
 * the panel and changed nothing. Each is compared at two values, in the build and in the middle of a held note (real
 * Tone and real worklets, rendered offline, no device opened).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { resolveObjectURL } from 'node:buffer';
import { installRealWebAudio, resolveWorkletsFromPublic } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@/types/instrument';

let Tone: typeof import('tone');
let factory: typeof import('../factories/ToneJSSynthFactory');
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
} as const;
type SynthType = keyof typeof SYNTHS;

const EDIT_AT = 0.6;
const RATE = 44100;

/** A3 from 0.05 to 1.0 s; `edit` reaches the synth at 0.6 s, while the note is held. */
async function render(type: SynthType, turned: object = {}, edit?: object): Promise<Float32Array> {
  const { key, create, block } = SYNTHS[type];
  const start = { ...block(), ...turned };
  const buffer = await Tone.Offline((context) => {
    const synth = create()({ id: 1, name: 't', synthType: type, volume: -6, [key]: start } as unknown as InstrumentConfig) as unknown as Live;
    synth.connect(Tone.getDestination());
    synth.triggerAttack('A3', 0.05, 1);
    synth.triggerRelease('A3', 1);
    if (edit) context.setTimeout(() => synth.applyConfig({ ...start, ...edit }), EDIT_AT);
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
