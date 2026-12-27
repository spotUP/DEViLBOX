// @vitest-environment node
/**
 * A volume command on a row without a note, on the shared chips whose own velocity curve does not end in silence (see
 * sharedChipNoteLevel.test.ts): the level is that of a note struck at that velocity, and volume 0 is silent.
 * The real ToneEngine code, synth classes, worklets and WASM run. The ROM chips play data made here, not a real ROM.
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
import { YMF271Synth } from '@engine/ymf271/YMF271Synth';
import { AstrocadeSynth } from '@engine/astrocade/AstrocadeSynth';
import { RolandSASynth } from '@engine/roland_sa/RolandSASynth';
import { SWP00Synth } from '@engine/swp00/SWP00Synth';
import { RF5C400Synth } from '@engine/rf5c400/RF5C400Synth';
import { TR707Synth } from '@engine/tr707/TR707Synth';

const RATE = 48000;
const MIDI: Record<string, number> = { C4: 60, 'F#4': 66, 'C#5': 73 };
const HALF = 20 * Math.log10(0.5);
interface Chip { synth: object; send: (message: object) => unknown; render: (seconds: number) => Promise<Float32Array> }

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

async function mameChip(stem: string, prototype: object, setup: object[] = []): Promise<Chip> {
  const { send, node, render } = await worklet('mame', stem);
  for (const message of setup) await send(message);
  interface Keys { writeKeyOn(midi: number, velocity: number, time?: number): void }
  const synth = Object.assign(Object.create(prototype) as Keys, {
    _isReady: true, _disposed: false, output: output(), workletNode: node,
    triggerAttack(this: Keys, name: string, time: number, velocity: number) { this.writeKeyOn(MIDI[name], velocity, time); },
  });
  return { synth, send, render };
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

const rom = (data: Uint8Array | Int16Array, more: object = { offset: 0 }) => ({ type: 'loadROM', data: data.buffer, size: data.byteLength, ...more });
const sine = (period: number) => Int16Array.from({ length: 0x10000 }, (_, i) => Math.round(20000 * Math.sin((2 * Math.PI * i) / period)));
const drums = Uint8Array.from({ length: 0x20000 }, (_, i) => Math.round(128 + 100 * Math.sin((2 * Math.PI * i) / 64)));

/**
 * `second`: the key the command is for. `settle`: samples after the command that are not compared, while the level
 * slides. `share`: the difference allowed after that, as a part of the peak: the drum filters remember the louder hit.
 */
interface Chips { type: string; chipOf: () => Promise<Chip>; second: string; settle: number; share: number }
const CHIPS: Chips[] = [
  { type: 'MAMEYMF271', chipOf: () => mameChip('YMF271', YMF271Synth.prototype), second: 'F#4', settle: 512, share: 0 },
  { type: 'MAMEAstrocade', chipOf: () => mameChip('Astrocade', AstrocadeSynth.prototype), second: 'F#4', settle: 128, share: 0 },
  { type: 'MAMERSA', chipOf: () => mameChip('RolandSA', RolandSASynth.prototype, [0, 1, 2].map((romId) => rom(sine(16), { romId }))), second: 'F#4', settle: 1024, share: 0 },
  { type: 'MAMESWP00', chipOf: () => mameChip('SWP00', SWP00Synth.prototype, [rom(sine(128))]), second: 'F#4', settle: 5000, share: 0 },
  { type: 'MAMERF5C400', chipOf: () => mameChip('RF5C400', RF5C400Synth.prototype, [rom(new Uint8Array(4096))]), second: 'F#4', settle: 128, share: 0 },
  { type: 'MAMETR707', chipOf: () => mameChip('TR707', TR707Synth.prototype, [rom(drums)]), second: 'C#5', settle: 4096, share: 0.002 },
];

/** C4 on channel 0 and `second` on channel 1, 0.1 s of sound, then the command on channel 1: the sound after it. */
async function play({ chipOf, type }: Chips, second?: { name: string; velocity?: number }, volumeDb?: number) {
  const chip = await chipOf();
  const { engine, note } = engineFor(chip.synth, type);
  note('C4', 0);
  if (second) note(second.name, 1, second.velocity);
  await chip.render(0.1);
  if (volumeDb !== undefined) engine.setChannelVolume(1, volumeDb, -1);
  return chip.render(0.4);
}

/** The first note alone. The Astrocade tunes all its voices from the keys held, so there the second key has come and gone. */
async function alone(chip: Chips) {
  if (chip.type !== 'MAMEAstrocade') return play(chip);
  const { synth, send, render } = await chip.chipOf();
  const { note } = engineFor(synth, chip.type);
  note('C4', 0);
  note(chip.second, 1);
  await render(0.1);
  await send({ type: 'noteOff', note: MIDI[chip.second] });
  return render(0.4);
}

const peak = (x: Float32Array) => x.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
const largestStep = (x: Float32Array) => x.reduce((most, v, i) => (i ? Math.max(most, Math.abs(v - x[i - 1])) : 0), 0);

describe.each(CHIPS)('a volume command without a note on $type', (chip) => {
  const { second, settle, share } = chip;
  beforeAll(installOpl3Globals);
  const apart = (a: Float32Array, b: Float32Array) => difference(a.subarray(settle), b.subarray(settle));

  it('sounds as if its own note had been struck at that velocity, and changes nothing else', async () => {
    const both = await play(chip, { name: second });
    const commanded = await play(chip, { name: second }, HALF);
    const struck = await play(chip, { name: second, velocity: 0.5 });
    expect(rms(both)).toBeGreaterThan(1e-3);
    expect(apart(both, struck)).toBeGreaterThan(1e-3);
    expect(apart(commanded, struck)).toBeLessThanOrEqual(share * peak(struck));
  });

  it('at volume 0 is silent and leaves the other channel alone', async () => {
    const first = await alone(chip);
    expect(rms(first)).toBeGreaterThan(1e-3);
    expect(apart(await play(chip, { name: second }, -Infinity), first)).toBeLessThanOrEqual(share * peak(first));
  });

  it.each([HALF, -Infinity])('at %d dB makes no step larger than the notes themselves have', async (db) => {
    const both = await play(chip, { name: second });
    const commanded = await play(chip, { name: second }, db);
    expect(difference(commanded, both), 'the volume command changed nothing').not.toBe(0);
    expect(largestStep(commanded)).toBeLessThanOrEqual(largestStep(both) * 1.01);
  });
});

// The other chips here have one voice for each key
it.each(CHIPS.filter(({ type }) => /YMF271|Astrocade|RSA|RF5C400/.test(type)))(
  'a volume command on $type silences the newest of two voices on one key, not the older', async (chip) => {
    installOpl3Globals();
    const first = await play(chip);
    expect(rms(first)).toBeGreaterThan(1e-3);
    expect(difference((await play(chip, { name: 'C4' }, -Infinity)).subarray(chip.settle), first.subarray(chip.settle))).toBe(0);
  });
