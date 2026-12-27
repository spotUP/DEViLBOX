// @vitest-environment node
/**
 * A volume command on a row without a note, heard on more synths that play every tracker channel on one instance (see
 * sharedChipNoteLevel.test.ts): two channels hold a note, one gets the command, and the other must stay as it was.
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
import { gpTestSetup } from '@/engine/rolandgp/__tests__/gpTestRom';
import { SCSPSynth } from '@engine/scsp/SCSPSynth';
import { ICS2115Synth } from '@engine/ics2115/ICS2115Synth';
import { ZSG2Synth } from '@engine/zsg2/ZSG2Synth';
import { KS0164Synth } from '@engine/ks0164/KS0164Synth';
import { PS1SPUSynth } from '@engine/ps1spu/PS1SPUSynth';
import { RolandGPSynth } from '@engine/rolandgp/RolandGPSynth';
import { MU2000Synth } from '@engine/mu2000/MU2000Synth';
import { SWP30_SLOT, swp30Attenuation } from '@engine/mu2000/swp30Registers';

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

async function mameChip(stem: string, prototype: object, setup: object[] = []): Promise<Chip> {
  const { send, node, render } = await worklet('mame', stem);
  for (const message of setup) await send(message);
  interface Keys { writeKeyOn(midi: number, velocity: number, time?: number): void }
  const synth = Object.assign(Object.create(prototype) as Keys, {
    _isReady: true, _disposed: false, output: output(), workletNode: node,
    triggerAttack(this: Keys, name: string, time: number, velocity: number) { this.writeKeyOn(MIDI[name], velocity, time); },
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

/** A looped sine of 64 samples: descriptor (start, loop, end, flags, base note), then big-endian words. */
function ks0164Rom(): object {
  const length = 8192, start = 0x8100, end = start + length * 2;
  const data = new Uint8Array(end + 4);
  data.set([0, start >> 8, start & 255, 0, start >> 8, start & 255, end >> 16, (end >> 8) & 255, end & 255, 2, 60], 0x8000);
  const view = new DataView(data.buffer);
  for (let i = 0; i < length; i++) view.setInt16(start + i * 2, Math.round(30000 * Math.sin((2 * Math.PI * i) / 64)));
  return { type: 'loadROM', offset: 0, size: data.length, data: data.buffer };
}
const zsg2Rom = () => ({ type: 'loadROM', data: Uint32Array.from({ length: 0x10000 }, (_, i) => (i & 16 ? 0x7f7f7f0f : 0x81818101)).buffer });

/**
 * `settle`: samples after the command that are not compared. `share`: the difference allowed, as a part of the peak.
 * Both are 0 for a chip that matches bit for bit. The resamplers of the PlayStation and Roland chips remember a few
 * samples from before the command, and the Roland envelope moves in rounded steps.
 */
interface Match { settle: number; share: number }
const EXACT: Match = { settle: 0, share: 0 };
const CHIPS: [string, () => Promise<Chip>, Match][] = [
  ['SCSP', () => mameChip('SCSP', SCSPSynth.prototype), EXACT],
  ['MAMEICS2115', () => mameChip('ICS2115', ICS2115Synth.prototype, [{ type: 'loadROM', offset: 0, size: 4096, data: new ArrayBuffer(4096) }]), EXACT],
  ['MAMEZSG2', () => mameChip('ZSG2', ZSG2Synth.prototype, [zsg2Rom()]), EXACT],
  ['MAMEKS0164', () => mameChip('KS0164', KS0164Synth.prototype, [ks0164Rom()]), EXACT],
  ['MAMEPS1SPU', () => mameChip('PS1SPU', PS1SPUSynth.prototype), { settle: 128, share: 0.001 }],
  // Chorus send off: its tail remembers the louder note
  ['MAMERolandGP', () => mameChip('RolandGP', RolandGPSynth.prototype, [...gpTestSetup(), { type: 'setParameter', paramId: 32, value: 0 }]), { settle: 1024, share: 0.03 }],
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

describe.each(CHIPS)('a volume command without a note on %s', (synthType, chipOf, { settle, share }) => {
  beforeAll(installOpl3Globals);
  const peak = (x: Float32Array) => x.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  const apart = (a: Float32Array, b: Float32Array) => difference(a.subarray(settle), b.subarray(settle));

  it('sounds as if its own note had been struck at that velocity, and changes nothing else', async () => {
    const both = await play(chipOf, synthType, { name: 'F#4' });
    const commanded = await play(chipOf, synthType, { name: 'F#4' }, HALF);
    const struck = await play(chipOf, synthType, { name: 'F#4', velocity: 0.5 });
    expect(rms(both)).toBeGreaterThan(1e-3);
    expect(apart(both, struck)).toBeGreaterThan(1e-3);
    expect(apart(commanded, struck)).toBeLessThanOrEqual(share * peak(struck));
  });

  it('at volume 0 leaves the other channel alone', async () => {
    const alone = await play(chipOf, synthType);
    expect(rms(alone)).toBeGreaterThan(1e-3);
    expect(apart(await play(chipOf, synthType, { name: 'F#4' }, -Infinity), alone)).toBeLessThanOrEqual(share * peak(alone));
  });
});

// The other chips here have one voice for each key
it.each(CHIPS.filter(([type]) => /SCSP|ICS2115/.test(type)))(
  'a volume command on %s silences the newest of two voices on one key, not the older', async (synthType, chipOf) => {
    installOpl3Globals();
    const alone = await play(chipOf, synthType);
    expect(rms(alone)).toBeGreaterThan(1e-3);
    expect(difference(await play(chipOf, synthType, { name: 'C4' }, -Infinity), alone)).toBe(0);
  });

it('a volume command on MAMESWP30 writes only the level register of its own voice', () => {
  // Registers only: the SWP30 has no sound without its wave ROM
  installOpl3Globals();
  const writes: [number, number][] = [];
  const synth = Object.assign(Object.create(MU2000Synth.prototype) as object, {
    output: output(), handle: 1, isInitialized: true, romLoaded: true, sample: null, audioContext: { sampleRate: RATE },
    voices: Array.from({ length: 64 }, () => ({ note: 0, velocity: 0, channel: 0, active: false, startTime: 0 })),
    whenLoaded: (action: () => void) => action(),
    mameEngine: {
      write16: (_handle: number, register: number, value: number) => writes.push([register, value]),
      scheduleAt: (_handle: number, _time: number, action: () => void) => action(),
    },
  });
  const { engine, note } = engineFor(synth, 'MAMESWP30');
  note('C4', 0);
  note('F#4', 1);
  expect(writes.length).not.toBe(0);
  writes.length = 0;
  engine.setChannelVolume(1, HALF, -1);
  engine.setChannelVolume(1, -Infinity, -1);
  const register = 0x40 + SWP30_SLOT.RELEASE_VOLUME;
  expect(writes).toEqual([[register, swp30Attenuation(63 / 127)], [register, 0xff]]);
});
