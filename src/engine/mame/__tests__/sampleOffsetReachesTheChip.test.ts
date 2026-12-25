// @vitest-environment node
/**
 * 9xx did nothing on the MAME sample chips: the message it became had no reader in any worklet and no chip took a
 * start position. Each case drives the real synth class into its real worklet and shipped WASM with a sample that is
 * silent for its first 2048 samples, and measures when the sound begins.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { ROOT, startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { C352Synth } from '@engine/c352/C352Synth';
import { CMISynth } from '@engine/cmi/CMISynth';
import { ES5503Synth } from '@engine/es5503/ES5503Synth';
import { FZSynth } from '@engine/fz/FZSynth';
import { ICS2115Synth } from '@engine/ics2115/ICS2115Synth';
import { K054539Synth } from '@engine/k054539/K054539Synth';
import { KS0164Synth } from '@engine/ks0164/KS0164Synth';
import { PS1SPUSynth } from '@engine/ps1spu/PS1SPUSynth';
import { RolandGPSynth } from '@engine/rolandgp/RolandGPSynth';
import { gpTestSetup } from '@engine/rolandgp/__tests__/gpTestRom';
import { RF5C400Synth } from '@engine/rf5c400/RF5C400Synth';
import { SCSPSynth } from '@engine/scsp/SCSPSynth';
import { SWP00Synth } from '@engine/swp00/SWP00Synth';
import { YMF271Synth } from '@engine/ymf271/YMF271Synth';
import { YMOPQSynth } from '@engine/ymopq/YMOPQSynth';
import { ZSG2Synth } from '@engine/zsg2/ZSG2Synth';

const LENGTH = 8192, SILENT = 2048;
const RATE = 48000;

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

/** Silence, then a loud square wave of 32 samples. */
const wave = (loud: number) => Array.from({ length: LENGTH }, (_, i) => (i < SILENT ? 0 : i & 16 ? loud : -loud));
const bytes8 = (zero = 0) => Uint8Array.from(wave(100), (v) => (v + zero) & 0xff);
const bytes16 = () => new Uint8Array(Int16Array.from(wave(24000)).buffer);
const rom = (data: Uint8Array) => ({ type: 'loadROM', offset: 0, size: data.length, data: data.buffer });

function ks0164Rom(): Uint8Array {
  const data = new Uint8Array(0x8000 + 0x100 + LENGTH * 2);
  const start = 0x8100, end = start + LENGTH * 2;
  // One descriptor: start, loop, end (24 bits each), flags, base note
  data.set([0, start >> 8, start & 255, 0, start >> 8, start & 255, end >> 16, (end >> 8) & 255, end & 255, 0, 60], 0x8000);
  // The ROM words are big-endian
  data.set(Uint8Array.from(bytes16(), (_, i, a = bytes16()) => a[i ^ 1]), start);
  return data;
}

const end8 = () => { const data = new Uint8Array(LENGTH + 16).fill(0x80); data.set(bytes8()); return data; };
const words = (data: number[]) => new Uint8Array(Uint32Array.from(data).buffer);

type Chip = [name: string, Synth: new () => object, note: number, setup: object[]];
const CHIPS: Chip[] = [
  ['C352', C352Synth, 102, [rom(bytes8()), { type: 'configureVoice', voice: 0, bank: 0, start: 0, end: LENGTH - 1, loop: 0, freq: 0, flags: 2 }]],
  ['RF5C400', RF5C400Synth, 57, [rom(bytes16()), ...[[0, 0], [1, 0], [3, LENGTH - 1], [4, 0], [5, 0], [8, 0]].map(([reg, data]) => ({ type: 'writeRegister', offset: 0x400 + reg, data }))]],
  // A voice is 8-bit until its register 0 says otherwise; the end address counts bytes
  ['ICS2115', ICS2115Synth, 45, [rom(bytes8()), ...[[2, 0], [3, 0], [4, LENGTH >> 4], [5, 0]].map(([reg, data]) => ({ type: 'writeRegister', voice: 0, reg, data }))]],
  ['ICS2115', ICS2115Synth, 45, [rom(bytes16()), ...[[0, 0], [2, 0], [3, 0], [4, LENGTH >> 3], [5, 0]].map(([reg, data]) => ({ type: 'writeRegister', voice: 0, reg, data }))]],
  ['K054539', K054539Synth, 69, [rom(end8()), { type: 'configureChannel', channel: 0, startAddr: 0, loopAddr: 0, sampleType: 0, loopEnable: false, reverse: false }]],
  ['SCSP', SCSPSynth, 45, [{ type: 'loadSample', offset: 0, size: LENGTH * 2, data: bytes16().buffer }, ...[0, 1, 2, 3].map((slot) => ({ type: 'configureSlot', slot, sampleAddr: 0, loopStart: 0, loopEnd: LENGTH, loop: true, format: 0 }))]],
  ['ZSG2', ZSG2Synth, 60, [rom(words(Array.from({ length: LENGTH / 4 }, (_, i) => (i < SILENT / 4 ? 0 : i & 4 ? 0x7f7f7f70 : 0x81818180))))]],
  ['KS0164', KS0164Synth, 60, [rom(ks0164Rom())]],
  ['SWP00', SWP00Synth, 60, [rom(bytes16())]],
  ['FZ', FZSynth, 60, [{ type: 'loadSample', data: bytes16().buffer }, rom(bytes16())]],
  ['PS1SPU', PS1SPUSynth, 60, [{ type: 'loadSample', data: bytes16().buffer, sampleRate: 44100, baseNote: 60, loop: true }]],
  ['RolandGP', RolandGPSynth, 74, gpTestSetup(SILENT)],
  ['CMI', CMISynth, 60, [{ type: 'loadSample', data: bytes8(128).buffer }]],
];

async function start([name, Synth, note, setup]: Chip) {
  const { proc, send } = await startWorklet('mame', name, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  for (const message of setup) await send(message);
  const synth = Object.assign(new Synth(), {
    _isReady: true, romLoaded: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } },
  }) as unknown as MAMEBaseSynth;
  /** Plays a note and gives the output sample its sound begins at, then lets it end. */
  return (offset?: number) => {
    if (offset !== undefined) synth.setSampleOffset(offset);
    synth.triggerAttack(note, undefined, 1);
    const sound: number[] = [];
    for (let i = 0; i < RATE / 4; i += 128) {
      const out = stereoOutputs(1);
      proc.process([], out);
      sound.push(...out[0][0]);
    }
    synth.releaseAll();
    for (let i = 0; i < RATE * 2; i += 128) proc.process([], stereoOutputs(1));
    const peak = sound.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
    expect(peak).toBeGreaterThan(0.001);
    return sound.findIndex((v) => Math.abs(v) > peak / 4);
  };
}

describe('a sample offset (9xx)', () => {
  it.each(CHIPS)('starts the sample of the %s later, for that note only', async (...chip) => {
    const begins = await start(chip);
    const plain = begins();
    const half = begins(SILENT / 2);
    const after = begins();
    const past = begins(255 * 256);
    console.log(`[offset] ${chip[0]} ${plain} ${half} ${after} ${past}`);
    // Half of the silence is skipped, so the sound begins in half the time
    expect(half / plain).toBeGreaterThan(0.42);
    expect(half / plain).toBeLessThan(0.58);
    expect(Math.abs(after - plain)).toBeLessThan(plain * 0.03);
    expect(Math.abs(past - plain)).toBeLessThan(plain * 0.03); // past the end: from the start
  });
});

describe('note messages of the chips that choose their own voice', () => {
  const common = readFileSync(resolve(ROOT, 'public/mame/mameChipWorklet.js'), 'utf8');
  it.each<[string, new () => object]>([
    ['C352', C352Synth], ['ICS2115', ICS2115Synth], ['RF5C400', RF5C400Synth], ['ES5503', ES5503Synth],
    ['SCSP', SCSPSynth], ['YMF271', YMF271Synth], ['K054539', K054539Synth], ['YMOPQ', YMOPQSynth],
  ])('of the %s carry nothing the shared worklet does not read', (_name, Synth) => {
    const posted: Record<string, unknown>[] = [];
    const synth = Object.assign(new Synth(), {
      _isReady: true, romLoaded: true, workletNode: { port: { postMessage: (m: Record<string, unknown>) => posted.push(m) } },
    }) as unknown as MAMEBaseSynth;
    synth.triggerAttack(60, 0, 1);
    synth.triggerRelease(0);
    const notes = posted.filter((m) => m.type === 'noteOn' || m.type === 'noteOff');
    expect(notes.length).toBe(2);
    const unread = notes.flatMap((m) => Object.keys(m)).filter((key) => !new RegExp(`(data|ev)\\.${key}\\b`).test(common));
    expect(unread).toEqual([]);
  });
});
