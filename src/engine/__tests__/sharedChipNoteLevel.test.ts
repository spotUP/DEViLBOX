// @vitest-environment node
/**
 * A volume command on a row without a note, heard: OPL3, C352 and K054539 play every tracker channel on one shared chip.
 * Two channels hold a note, one gets the command: its note must fall by the chip's own curve, the other must not move.
 * The real ToneEngine code, synth classes, worklets and WASM run.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('@/utils/audio-context', async () => {
  const actual = await vi.importActual<typeof import('@/utils/audio-context')>('@/utils/audio-context');
  const rig = await import('@/engine/opl3/__tests__/opl3SynthRig');
  return { ...actual, getDevilboxAudioContext: () => rig.makeFakeContext() };
});
import type { InstrumentConfig } from '@typedefs/instrument';
import { installOpl3Globals, render as renderOpl3, settle } from '@/engine/opl3/__tests__/opl3SynthRig';
import { startWorklet, stereoOutputs } from './workletHarness';
import { ToneEngine } from '../ToneEngine';
import { DEFAULT_OPL3 } from '@/types/instrument/defaults';
import { OPL3Synth } from '@engine/opl3/OPL3Synth';
import { C352Synth } from '@engine/c352/C352Synth';
import { K054539Synth } from '@engine/k054539/K054539Synth';

const RATE = 48000;
const MIDI: Record<string, number> = { C4: 60, 'F#4': 66 };
const hertz = (name: string) => 440 * 2 ** ((MIDI[name] - 69) / 12);
interface Chip { synth: object; render: (seconds: number) => Promise<Float32Array> }

async function mameChip(stem: string, prototype: object): Promise<Chip> {
  const { proc, send } = await startWorklet('mame', stem, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  await send({ type: 'loadROM', offset: 0, size: 256, data: new ArrayBuffer(256) }); // the default wave needs a ROM to be present
  const waiting: unknown[] = [];
  interface Keys { writeKeyOn(midi: number, velocity: number, time?: number): void }
  const synth = Object.assign(Object.create(prototype) as Keys, {
    _isReady: true, _disposed: false, output: { connect() {}, disconnect() {}, numberOfOutputs: 1, gain: { value: 1 } },
    workletNode: { port: { postMessage: (m: unknown) => waiting.push(m) } },
    triggerAttack(this: Keys, name: string, time: number, velocity: number) { this.writeKeyOn(MIDI[name], velocity, time); },
  });
  return { synth, render: async (seconds) => {
    for (const m of waiting.splice(0)) await send(m);
    const out = new Float32Array(Math.ceil((seconds * RATE) / 128) * 128);
    for (let i = 0; i < out.length; i += 128) {
      const block = stereoOutputs(1);
      proc.process([], block);
      out.set(block[0][0], i);
    }
    return out;
  } };
}

async function opl3Chip(): Promise<Chip> {
  const synth = new OPL3Synth();
  await synth.ensureInitialized();
  // getInstrument, which the test replaces, gives a channel its patch before the note
  for (const channel of [0, 1]) { synth.setChannel(channel); synth.applyConfig(DEFAULT_OPL3); }
  return { synth, render: async (seconds) => { await settle(); return renderOpl3(seconds); } };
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
  const note = (name: string, channel: number) => engine.triggerNote(5, name, 0, -2, 1, config, false, false, channel);
  return { engine, note };
}

/** Level of one frequency in dB, through a Hann window. */
function levelAt(x: Float32Array, frequency: number): number {
  let re = 0, im = 0;
  x.forEach((v, i) => {
    const w = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length)), phase = (2 * Math.PI * frequency * i) / RATE;
    re += w * Math.cos(phase); im += w * Math.sin(phase);
  });
  return 20 * Math.log10(Math.max(Math.hypot(re, im) / x.length, 1e-9));
}

const CHIPS: [string, () => Promise<Chip>, number][] = [
  ['OPL3', opl3Chip, 15 * 0.75],                                       // velocity 64 = 15 steps of 0.75 dB: (127 - 64) * 32 / 127, rounded down as for a struck note
  ['MAMEC352', () => mameChip('C352', C352Synth.prototype), 20 * Math.log10(255 / 126)], // linear volume
  ['MAMEK054539', () => mameChip('K054539', K054539Synth.prototype), (36 * 33) / 64],    // velocity 63 sounds at 31 of 64 steps: 33 steps down, 36 dB over all
];

describe.each(CHIPS)('a volume command without a note on %s', (synthType, start, fall) => {
  beforeAll(installOpl3Globals);

  /** Both notes' levels after an optional command on channel 1; a second chip without the command is the yardstick. */
  async function levels(volumeDb?: number): Promise<[number, number]> {
    const chip = await start();
    const { engine, note } = engineFor(chip.synth, synthType);
    note('C4', 0);
    note('F#4', 1);
    await chip.render(0.1);
    if (volumeDb !== undefined) engine.setChannelVolume(1, volumeDb, -1);
    await chip.render(0.1);
    const sound = await chip.render(0.5);
    return [levelAt(sound, hertz('C4')), levelAt(sound, hertz('F#4'))];
  }

  it('lowers the note of its own channel by the curve of the chip, and no other', async () => {
    const before = await levels(), after = await levels(20 * Math.log10(0.5));
    console.log(`[level] ${synthType}: before ${before.map((v) => v.toFixed(2))}, after ${after.map((v) => v.toFixed(2))} dB`);
    expect(before[0]).toBeGreaterThan(-60);
    expect(before[1]).toBeGreaterThan(-60);
    expect(Math.abs(after[0] - before[0])).toBeLessThan(0.2);
    expect(Math.abs(before[1] - after[1] - fall)).toBeLessThan(0.5);
  });

  it('silences it at volume 0, and no other', async () => {
    const before = await levels(), after = await levels(-Infinity);
    console.log(`[silence] ${synthType}: before ${before.map((v) => v.toFixed(2))}, after ${after.map((v) => v.toFixed(2))} dB`);
    expect(Math.abs(after[0] - before[0])).toBeLessThan(0.2);
    expect(before[1] - after[1]).toBeGreaterThan(30);
  });
});

it('OPL3 channels that play the same key each keep their own level', () => {
  const setKeyLevel = vi.fn();
  const synth = Object.assign(Object.create(OPL3Synth.prototype) as object, { setKeyLevel, setChannel() {}, triggerAttack() {}, output: { connect() {}, disconnect() {}, numberOfOutputs: 1, gain: { value: 1 } } });
  const { engine, note } = engineFor(synth, 'OPL3');
  note('C4', 0);
  note('C4', 1);
  engine.setChannelVolume(0, 0, -1);
  engine.setChannelVolume(1, 0, -1);
  expect(setKeyLevel.mock.calls.map(([channel]) => channel)).toEqual([0, 1]);
});
