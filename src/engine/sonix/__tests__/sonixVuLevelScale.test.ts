/**
 * The Sonix worklet's 'chLevels' feed puts a channel at Paula full scale on meter level 1.
 *
 * The C mixer scales each channel to Paula's per-channel DAC range (sonix.c "s *= vol * 0.25f"): a full-scale
 * wave at volume 64 peaks at 127 * 64 = 8128 of 32767. Dividing that peak by 32767 capped every Sonix meter at
 * 0.25 (6 of the 26 segments; Amazing3 measured 0.15 to 0.24), which the owner reported as "no vu's" in both
 * VU modes. The sibling Paula engines (UADE, JamCracker) report volume / 64, so volume 64 is level 1 there.
 */
import { describe, it, expect, beforeAll } from 'vitest';

interface Posted { type: string; levels?: number[] }
interface Proc {
  module: unknown;
  scopePtr: number;
  numChannels: number;
  port: { postMessage: (m: Posted) => void };
  getHeapU8: () => Uint8Array;
  postChannelScopes: (outputs: unknown[]) => void;
}

let Ctor!: new () => Proc;
const g = globalThis as Record<string, unknown>;

beforeAll(async () => {
  g.AudioWorkletProcessor = class { port = { postMessage() {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
  g.currentTime = 0;
  const workletPath: string = '../../../../public/sonix/Sonix.worklet.js';
  await import(/* @vite-ignore */ workletPath);
});

/** The levels the worklet posts when each channel's scope holds a constant sample at `peaks[ch]`. */
function postedLevels(peaks: number[]): number[] {
  const heap = new Uint8Array(8192);
  const proc = new Ctor();
  const posts: Posted[] = [];
  proc.port.postMessage = (m) => { posts.push(m); };
  proc.getHeapU8 = () => heap;
  proc.scopePtr = 16;
  proc.numChannels = peaks.length;
  proc.module = {
    _sonix_get_scope_count: () => 128,
    _sonix_get_channel_scope: (ch: number, ptr: number, n: number) => { new Int16Array(heap.buffer, ptr, n).fill(-peaks[ch]); },
  };
  for (let block = 0; block < 8; block++) proc.postChannelScopes([]);
  const levels = posts.find((m) => m.type === 'chLevels')?.levels;
  if (!levels) throw new Error('no chLevels posted after 8 blocks');
  return levels;
}

describe('Sonix VU level scale', () => {
  it('reports a Paula full-scale channel as level 1 and volume 47 of 64 as 47/64', () => {
    // 127 * 47 = 5969 is the channel-0 peak sonix.c records as verified 1:1 against UADE.
    const levels = postedLevels([127 * 64, 127 * 47, 0, 127 * 32]);
    expect(levels[0]).toBe(1);
    expect(levels[1]).toBeCloseTo(47 / 64, 5);
    expect(levels[2]).toBe(0);
    expect(levels[3]).toBeCloseTo(0.5, 5);
  });
});
