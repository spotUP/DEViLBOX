// @vitest-environment node
/**
 * A volume command on a row without a note, heard on more synths that play every tracker channel on one instance (see
 * sharedChipNoteLevel.test.ts): two channels hold a note, one gets the command, and the other must stay bit-identical.
 * The real ToneEngine code, synth classes, worklets and WASM run.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('@/utils/audio-context', async () => {
  const actual = await vi.importActual<typeof import('@/utils/audio-context')>('@/utils/audio-context');
  const rig = await import('@/engine/opl3/__tests__/opl3SynthRig');
  return { ...actual, getDevilboxAudioContext: () => rig.makeFakeContext() };
});
import type { InstrumentConfig } from '@typedefs/instrument';
import { installOpl3Globals } from '@/engine/opl3/__tests__/opl3SynthRig';
import { startWorklet, stereoOutputs } from './workletHarness';
import { ToneEngine } from '../ToneEngine';
import { D50_BLOCK, D50_INIT_PATCH } from '@engine/d50/d50Patch';
import { D50Synth } from '@engine/d50/D50Synth';
import { VASynthSynth } from '@engine/vasynth/VASynthSynth';
import { ASCSynth } from '@engine/asc/ASCSynth';
import { SNKWaveSynth } from '@engine/snkwave/SNKWaveSynth';
import { FZSynth } from '@engine/fz/FZSynth';
import { TIASynth } from '@engine/tia/TIASynth';
import { CMISynth } from '@engine/cmi/CMISynth';
import { ES5503Synth } from '@engine/es5503/ES5503Synth';
import { MSM5232Synth } from '@engine/msm5232/MSM5232Synth';

const RATE = 48000;
const MIDI: Record<string, number> = { C4: 60, 'F#4': 66 };
const HALF = 20 * Math.log10(0.5);
interface Chip { synth: object; render: (seconds: number) => Promise<Float32Array> }

/** The synth's messages, sent to its worklet before each render. */
async function worklet(dir: string, stem: string) {
  const { proc, send } = await startWorklet(dir, stem, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  const waiting: unknown[] = [];
  const render = async (seconds: number) => {
    for (const m of waiting.splice(0)) await send(m);
    const out = new Float32Array(Math.ceil((seconds * RATE) / 128) * 128);
    for (let i = 0; i < out.length; i += 128) {
      const block = stereoOutputs(1);
      proc.process([], block);
      out.set(block[0][0], i);
    }
    return out;
  };
  return { send, render, node: { port: { postMessage: (m: unknown) => waiting.push(m) } } };
}
const output = () => ({ connect() {}, disconnect() {}, numberOfOutputs: 1, gain: { value: 1 } });

async function mameChip(stem: string, prototype: object): Promise<Chip> {
  const { send, node, render } = await worklet('mame', stem);
  // Without a sample the FZ is silent: play its built-in sine
  if (stem === 'FZ') await send({ type: 'setParameter', paramId: 5, value: 1 });
  interface Keys { writeKeyOn(midi: number, velocity: number, time?: number): void }
  const synth = Object.assign(Object.create(prototype) as Keys, {
    _isReady: true, _disposed: false, output: output(), workletNode: node,
    triggerAttack(this: Keys, name: string, time: number, velocity: number) { this.writeKeyOn(MIDI[name], velocity, time); },
  });
  return { synth, render };
}

/** The starting patch in tune and dry, with Key Transpose at 2; `mode` 0 is Whole, 1 is Dual. */
async function d50(mode: number): Promise<Chip> {
  const { send, node, render } = await worklet('d50', 'D50');
  const { patch, upperPartial1, upperPartial2, lowerPartial1, lowerPartial2, upperCommon, lowerCommon } = D50_BLOCK;
  const bytes = Uint8Array.from(D50_INIT_PATCH);
  bytes[patch + 18] = mode;
  for (const partial of [upperPartial1, upperPartial2, lowerPartial1, lowerPartial2]) bytes[partial + 1] = 50;
  for (const position of [patch + 31, upperCommon + 45, lowerCommon + 45]) bytes[position] = 0;
  await send({ type: 'loadPatch', bytes });
  const synth = Object.assign(Object.create(D50Synth.prototype) as object, {
    ready: true, output: output(), worklet: node, bytes, transpose: 2, channel: 0, soundingKeys: new Map(), newestKeys: new Map(),
  });
  return { synth, render };
}

function engineFor(synth: object, synthType: string) {
  const config = { id: 5, name: 'chip', synthType, effects: [] } as unknown as InstrumentConfig;
  const engine = Object.assign(Object.create(ToneEngine.prototype) as object, {
    activeVoices: new Map(), channelMaxVoices: new Map(), channelLastNote: new Map(), channelSynthLanes: new Map(),
    instrumentSynthTypes: new Map(), instruments: new Map(), retryingAttack: new Map(),
    getSafeTime: (t?: number) => t ?? 0, getInstrument: () => synth, stopVoice: () => {}, voiceSource: () => ({ connect() {}, disconnect() {} }),
    createVoice: (_ch: number, instrument: unknown, note: string) => ({ instrument, note, nodes: {}, fadeoutStep: 0 }),
  }) as unknown as ToneEngine;
  Object.defineProperty(engine, '_channelCtx', { value: { activeVoices: new Map(), channelOutputs: new Map() } });
  Object.defineProperty(engine, '_laneCtx', { value: { lanes: new Map() } });
  // The rig's clock stands at 0: times before it are played as they arrive
  const note = (name: string, channel: number, velocity = 1) => engine.triggerNote(5, name, 0, -2, velocity, config, false, false, channel);
  return { engine, note };
}

const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
/** Largest difference between two renders: 0 is bit-identical. */
const difference = (a: Float32Array, b: Float32Array) => a.reduce((most, v, i) => Math.max(most, Math.abs(v - b[i])), 0);

const CHIPS: [string, () => Promise<Chip>][] = [
  ['MAMEVASynth', () => mameChip('VASynth', VASynthSynth.prototype)],
  ['MAMEASC', () => mameChip('ASC', ASCSynth.prototype)],
  ['MAMESNKWave', () => mameChip('SNKWave', SNKWaveSynth.prototype)],
  ['MAMEFZPCM', () => mameChip('FZ', FZSynth.prototype)],
  ['MAMETIA', () => mameChip('TIA', TIASynth.prototype)],
  ['MAMECMI', () => mameChip('CMI', CMISynth.prototype)],
  ['MAMEES5503', () => mameChip('ES5503', ES5503Synth.prototype)],
  ['MAMEMSM5232', () => mameChip('MSM5232', MSM5232Synth.prototype)],
];

/** C4 on channel 0 and `second` on channel 1, 0.1 s of sound, then the command on channel 1: the sound after it. */
async function play(chipOf: () => Promise<Chip>, synthType: string, second?: { name: string; velocity?: number }, volumeDb?: number) {
  const chip = await chipOf();
  const { engine, note } = engineFor(chip.synth, synthType);
  note('C4', 0);
  if (second) note(second.name, 1, second.velocity);
  await chip.render(0.1);
  if (volumeDb !== undefined) engine.setChannelVolume(1, volumeDb, -1);
  return chip.render(0.4);
}

describe.each(CHIPS)('a volume command without a note on %s', (synthType, chipOf) => {
  beforeAll(installOpl3Globals);

  it('sounds as if its own note had been struck at that velocity, and changes nothing else', async () => {
    const both = await play(chipOf, synthType, { name: 'F#4' });
    const commanded = await play(chipOf, synthType, { name: 'F#4' }, HALF);
    const struck = await play(chipOf, synthType, { name: 'F#4', velocity: 0.5 });
    expect(rms(both)).toBeGreaterThan(1e-3);
    expect(difference(both, struck)).toBeGreaterThan(1e-3);
    expect(difference(commanded, struck)).toBe(0);
  });

  it('at volume 0 leaves the other channel alone, bit for bit', async () => {
    const alone = await play(chipOf, synthType);
    expect(rms(alone)).toBeGreaterThan(1e-3);
    expect(difference(await play(chipOf, synthType, { name: 'F#4' }, -Infinity), alone)).toBe(0);
  });
});

it.each(CHIPS.filter(([type]) => /SNKWave|TIA|ES5503|MSM5232/.test(type)))(
  'on %s silences the newest of two voices on one key, not the older', async (synthType, chipOf) => {
    installOpl3Globals();
    const alone = await play(chipOf, synthType);
    expect(difference(await play(chipOf, synthType, { name: 'C4' }, -Infinity), alone)).toBe(0);
  });

describe('a volume command without a note on D50', () => {
  beforeAll(installOpl3Globals);

  /** Level of one frequency in dB, through a Hann window. */
  function levelAt(x: Float32Array, midi: number): number {
    let re = 0, im = 0;
    x.forEach((v, i) => {
      const w = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length)), phase = (2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) * i) / RATE;
      re += w * Math.cos(phase); im += w * Math.sin(phase);
    });
    return 20 * Math.log10(Math.max(Math.hypot(re, im) / x.length, 1e-9));
  }

  it.each([['Whole', 0], ['Dual', 1]])('halves its own note by 6 dB in %s mode and keeps the other', async (_name, mode) => {
    const before = await play(() => d50(mode), 'D50', { name: 'F#4' });
    const after = await play(() => d50(mode), 'D50', { name: 'F#4' }, HALF);
    const [keptBefore, keptAfter] = [before, after].map((x) => levelAt(x, 62));
    const [ownBefore, ownAfter] = [before, after].map((x) => levelAt(x, 68));
    expect(Math.min(keptBefore, ownBefore)).toBeGreaterThan(-60);
    expect(Math.abs(keptAfter - keptBefore)).toBeLessThan(0.1);
    expect(Math.abs(ownBefore - ownAfter - 6.02)).toBeLessThan(0.3);
  });

  it('at volume 0 leaves the other channel alone, bit for bit', async () => {
    // The command comes before the first sample: the tone's equalizer remembers what it was fed
    const render = async (second: boolean) => {
      const chip = await d50(0);
      const { engine, note } = engineFor(chip.synth, 'D50');
      note('C4', 0);
      if (second) { note('F#4', 1); engine.setChannelVolume(1, -Infinity, -1); }
      return chip.render(0.4);
    };
    const alone = await render(false);
    expect(rms(alone)).toBeGreaterThan(1e-3);
    expect(difference(await render(true), alone)).toBe(0);
  });
});
