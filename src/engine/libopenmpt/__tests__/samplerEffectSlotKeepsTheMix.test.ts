// @vitest-environment node
/**
 * Owner 2026-12-23: the voices of a song built in DEViLBOX were "completely dry" while their instruments
 * had echo and reverb on. The module player sounds the Samplers of a song, past their effect chains.
 * An isolation slot can now carry one instrument, so its notes reach their chain. The invariant: every note
 * is in exactly one output, so main plus slots is still the plain mix. Real worklet, real libopenmpt.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EMPTY_CELL } from '@/types/tracker';
import { createModuleForSong } from '@engine/libopenmpt/OpenMPTEditBridge';

type Slot = { channelMask: number; only?: number[]; without?: number[] };
type Proc = {
  handleMessage_: (m: { data: { cmd: string; val?: unknown } }) => void;
  process: (i: unknown[], o: Float32Array[][], p: unknown) => boolean;
  isolationSlots: (Slot | null)[];
};

let Ctor: (new (o: unknown) => Proc) | null = null;
const loadWorklet = async (): Promise<new (o: unknown) => Proc> => {
  if (Ctor) return Ctor;
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
  g.sampleRate = 48000;
  g.currentTime = 0;
  const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
  await import(/* @vite-ignore */ workletPath);
  for (let i = 0; i < 100 && !g.__libopenmpt; i++) await new Promise((r) => setTimeout(r, 100));
  return Ctor!;
};

/** Play a module with these slots; outputs[0] is the main mix, outputs[n] slot n-1, left channel. */
async function render(module: ArrayBuffer, slots: Slot[], blocks = 800): Promise<Float32Array[]> {
  const p = new (await loadWorklet())({});
  p.handleMessage_({ data: { cmd: 'play', val: module.slice(0) } });
  slots.forEach((s, slotIndex) => p.handleMessage_({ data: { cmd: 'addIsolation', val: { slotIndex, ...s } } }));
  const out = Array.from({ length: slots.length + 1 }, () => new Float32Array(blocks * 128));
  for (let b = 0; b < blocks; b++) {
    const o = Array.from({ length: 5 }, () => [new Float32Array(128), new Float32Array(128)]);
    p.process([], o, {});
    out.forEach((a, i) => a.set(o[i][0], b * 128));
  }
  p.handleMessage_({ data: { cmd: 'stop' } });
  return out;
}
const energy = (a: Float32Array, from = 0, to = a.length): number => a.subarray(from, to).reduce((s, v) => s + v * v, 0);
const sum = (...parts: Float32Array[]): Float32Array => parts[0].map((_, i) => parts.reduce((s, p) => s + p[i], 0));
const worst = (a: Float32Array, b: Float32Array): number => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

const fixture = (file: string): ArrayBuffer => {
  const b = readFileSync(join(process.cwd(), 'src/__tests__/fixtures', file));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

function wav(frames: number, halfPeriod: number): ArrayBuffer {
  const v = new DataView(new ArrayBuffer(44 + frames * 2));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + frames * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) v.setInt16(44 + i * 2, Math.floor(i / halfPeriod) & 1 ? 12000 : -12000, true);
  return v.buffer as ArrayBuffer;
}

/** A song built in the editor: instrument 1 on row 0 and instrument 2 on row 8 of channel 1, instrument 2 also on channel 2. */
async function builtSong(): Promise<ArrayBuffer> {
  const rows = (notes: Record<number, number>) => Array.from({ length: 16 }, (_, r) => ({ ...EMPTY_CELL, ...(notes[r] && { note: 49, instrument: notes[r] }) }));
  const sampler = (id: number, half: number) => ({ id, name: `s${id}`, synthType: 'Sampler',
    sample: { audioBuffer: wav(20000, half), baseNote: 'C3', sampleRate: 44100, loop: false, loopStart: 0, loopEnd: 0 } });
  const data = await createModuleForSong({
    numChannels: 2, patterns: [{ length: 16, channels: [{ rows: rows({ 0: 1, 8: 2 }) }, { rows: rows({ 8: 2 }) }] }],
    songPositions: [0], initialSpeed: 6, initialBPM: 125, instruments: [sampler(1, 40), sampler(2, 25)],
  } as never, () => false);
  return data!;
}

describe('an instrument with effects plays from its own slot', () => {
  it('in a song built in DEViLBOX the slot has that instrument only and the main mix has the rest', async () => {
    const song = await builtSong();
    const [ref] = await render(song, []);
    const [main, slot] = await render(song, [{ channelMask: -1, only: [2] }]);
    const row8 = Math.round(8 * 6 * 0.02 * 48000);
    expect(energy(ref, 0, row8 - 512)).toBeGreaterThan(1);
    expect(energy(slot, 0, row8 - 512), 'instrument 1 is not in the slot').toBeLessThan(1e-6);
    expect(energy(slot, row8, row8 + 8000), 'instrument 2 is in the slot').toBeGreaterThan(1);
    expect(energy(main, row8 + 1000, row8 + 8000), 'instrument 2 left the main mix').toBeLessThan(1e-3 * energy(slot, row8 + 1000, row8 + 8000));
    expect(worst(sum(main, slot), ref)).toBeLessThan(1e-3);
  }, 60000);

  it.each(['micro15-goto80.mod', 'ultraux-vision.mod'])('%s: every note is in exactly one output', async (file) => {
    const mod = fixture(file);
    const [ref] = await render(mod, []);
    for (const id of [1, 2, 3]) {
      const [main, only, rest] = await render(mod, [{ channelMask: -1, only: [id] }, { channelMask: -1, without: [id] }]);
      expect(worst(main, new Float32Array(main.length)), `instrument ${id}: nothing left over, nothing twice`).toBeLessThan(1e-3);
      expect(worst(sum(only, rest), ref)).toBeLessThan(1e-3);
    }
  }, 60000);

  it('a channel with effects of its own hands the instrument to a second slot, without doubling', async () => {
    const song = await builtSong();
    const [ref] = await render(song, []);
    const [main, ch1, ch1Two, two] = await render(song, [
      { channelMask: 1, without: [2] }, { channelMask: 1, only: [2] }, { channelMask: ~1, only: [2] }]);
    const [, all] = await render(song, [{ channelMask: -1, only: [2] }]);
    expect(worst(sum(main, ch1, ch1Two, two), ref)).toBeLessThan(1e-3);
    expect(worst(sum(ch1Two, two), all)).toBeLessThan(1e-3);
  }, 60000);

  it('a module edited while it plays keeps the slot on its instrument', async () => {
    const song = await builtSong();
    const p = new (await loadWorklet())({});
    p.handleMessage_({ data: { cmd: 'play', val: song.slice(0) } });
    p.handleMessage_({ data: { cmd: 'addIsolation', val: { slotIndex: 0, channelMask: -1, only: [2] } } });
    p.handleMessage_({ data: { cmd: 'hotReload', val: song.slice(0) } });
    expect(p.isolationSlots[0]).toMatchObject({ channelMask: -1, only: [2] });
    p.handleMessage_({ data: { cmd: 'stop' } });
  }, 60000);
});
