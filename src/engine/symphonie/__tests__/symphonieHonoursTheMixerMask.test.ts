/**
 * Muting a channel silences it in a Symphonie song. The engine sent the mixer's mask and the worklet had no case for it, so
 * mute and solo did nothing. Runs the shipped worklet with its wasm on a song whose only notes are in channel 0 or channel 2;
 * the mask has bit N set for an audible channel. A pair plays its left channel's notes on both sides, so mute silences both.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { SymphoniePlaybackData } from '../SymphoniePlaybackData';

interface Proc {
  initModule(rate: number, wasm: ArrayBuffer | null, js: string | null): Promise<void>;
  loadSong(d: SymphoniePlaybackData): void;
  handleMessage(d: { type: string; mask?: number }): Promise<void>;
  process(i: unknown, o: Float32Array[][]): boolean;
}
const dir = resolve(process.cwd(), 'public/symphonie');
const RATE = 48000;

async function boot(song: SymphoniePlaybackData, before?: number): Promise<Proc> {
  let Ctor: (new () => Proc) | null = null;
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: new () => Proc) => { Ctor = c; };
  g.sampleRate = RATE;
  new Function(readFileSync(resolve(dir, 'SymphonieWasm.worklet.js'), 'utf8'))();
  const mod: { exports: unknown } = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', readFileSync(resolve(dir, 'SymphonieWasm.js'), 'utf8'))(
    mod, mod.exports, createRequire(import.meta.url), dir, resolve(dir, 'SymphonieWasm.js'));
  g.createSymphonie = mod.exports;
  const p = new Ctor!();
  if (before !== undefined) await p.handleMessage({ type: 'setMuteMask', mask: before });
  const wasm = readFileSync(resolve(dir, 'SymphonieWasm.wasm'));
  await p.initModule(RATE, wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer, null);
  p.loadSong(song);
  await p.handleMessage({ type: 'play' });
  return p;
}
/** Peak of the left and the right side over the next 100 ms. */
function peaks(p: Proc): [number, number] {
  let l = 0, r = 0;
  for (let at = 0; at < RATE / 10; at += 128) {
    const L = new Float32Array(128), R = new Float32Array(128);
    p.process([], [[L, R]]);
    for (let i = 0; i < 128; i++) { l = Math.max(l, Math.abs(L[i])); r = Math.max(r, Math.abs(R[i])); }
  }
  return [l, r];
}
/** Four channels, a looped square wave held on channel `channel`. */
const songOn = (channel: number): SymphoniePlaybackData => ({
  numChannels: 4, cycle: 6, orderList: [0], orderSpeeds: [100], orderTranspose: [0], sampleDiff: 0,
  instruments: [{ type: 4, volume: 100, tune: 0, fineTune: 0, noDsp: true, multiChannel: 0, sampledFrequency: 8363,
    loopStart: 0, loopLen: 100 * 65536, numLoops: 0, samples: Float32Array.from({ length: 64 }, (_, i) => (i < 32 ? 0.8 : -0.8)) }],
  patterns: [{ numRows: 64, events: [{ row: 0, channel, note: 37, instrument: 1, volume: 100, cmd: 0, param: 100 }] }],
} as unknown as SymphoniePlaybackData);

describe('Symphonie and the mixer mask', () => {
  it.each([0, 2])('mutes channel %i on both sides and brings it back', async (channel) => {
    const p = await boot(songOn(channel));
    const open = peaks(p);
    expect(Math.min(...open), 'the song sounds').toBeGreaterThan(0.05);
    await p.handleMessage({ type: 'setMuteMask', mask: ~(1 << channel) });
    expect(peaks(p), 'muted').toEqual([0, 0]);
    await p.handleMessage({ type: 'setMuteMask', mask: 0b1111 });
    expect(Math.min(...peaks(p)), 'heard again, still running').toBeGreaterThan(0.05);
    await p.handleMessage({ type: 'setMuteMask', mask: 1 << channel });
    expect(Math.min(...peaks(p)), 'solo keeps it').toBeGreaterThan(0.05);
    await p.handleMessage({ type: 'setMuteMask', mask: 1 << (2 - channel) });
    expect(peaks(p), 'solo of another channel silences it').toEqual([0, 0]);
  });

  it('keeps a mask that arrives before the module is ready', async () => {
    expect(peaks(await boot(songOn(0), ~1))).toEqual([0, 0]);
  });
});
