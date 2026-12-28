/**
 * Duty Cycle holds 13 V2 synths (one a speech instrument); stopped, they cost 47 ms of every audio-thread
 * second (get_audio_worklet_profile, 2026-12-28): process() ran the whole engine for silence. With no key
 * held and the output silent for two seconds the worklet must stop calling the engine, wake in the same
 * block for a note, and never sleep under a held key or a sounding tail.
 * Real public/V2Synth.worklet.js in a stand-in AudioWorkletGlobalScope, stand-in WASM exports.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inlineWorkletImports } from '@/engine/__tests__/workletHarness';

const ROOT = resolve(__dirname, '../../../..');
const RATE = 48000;
const BLOCK = 128;
const BLOCKS_PER_SECOND = RATE / BLOCK;

type Proc = {
  port: { onmessage: ((e: { data: unknown }) => unknown) | null };
  process: (inputs: unknown[], outputs: Float32Array[][]) => boolean;
  [k: string]: unknown;
};

const g = globalThis as Record<string, unknown>;
let now = 0;
beforeEach(() => {
  now = 0;
  Object.defineProperty(g, 'currentTime', { get: () => now, configurable: true });
  g.sampleRate = RATE;
});
afterEach(() => { delete g.currentTime; delete g.sampleRate; });

function wired() {
  const src = inlineWorkletImports(readFileSync(resolve(ROOT, 'public/V2Synth.worklet.js'), 'utf8'), '.');
  let Processor!: new () => Proc;
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: () => {}, onmessage: null }; },
    registerProcessor: (_n: string, cls: new () => Proc) => { Processor = cls; },
  };
  new Function(...Object.keys(scope), src)(...Object.values(scope));
  const proc = new Processor();
  const heap = new Float32Array(BLOCK * 2 + 8);
  const engine = { renders: 0, level: 0, keyed: [] as number[] };
  proc.initialized = true;
  proc.renderBuffer = 16;
  proc.module = {
    _v2synth_note_on: (_c: number, note: number) => { engine.keyed.push(note); },
    _v2synth_note_off: () => {},
    _v2synth_render: (_b: number, n: number) => { engine.renders++; heap.fill(engine.level, 4, 4 + n * 2); },
    HEAPF32: heap,
  };
  const send = (m: object) => proc.port.onmessage?.({ data: m });
  const run = (blocks: number): number => {
    let peak = 0;
    for (let b = 0; b < blocks; b++) {
      const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
      proc.process([], [out]);
      now += BLOCK / RATE;
      for (const v of out[1]) peak = Math.max(peak, Math.abs(v));
    }
    return peak;
  };
  return { engine, send, run };
}

describe('idle V2 engine', () => {
  it('is not run after two silent seconds and wakes in the block of the next note', () => {
    const { engine, send, run } = wired();
    run(3 * BLOCKS_PER_SECOND);
    const before = engine.renders;
    run(BLOCKS_PER_SECOND);
    expect(engine.renders - before).toBe(0);

    engine.level = 0.25;
    send({ type: 'noteOn', channel: 0, note: 60, velocity: 100 });
    expect(run(1)).toBe(0.25);
    expect(engine.keyed).toEqual([60]);
  });

  it('keeps running under a held key and under a sounding tail', () => {
    const { engine, send, run } = wired();
    send({ type: 'noteOn', channel: 0, note: 60, velocity: 100 });
    run(4 * BLOCKS_PER_SECOND); // a held key that is silent (a pause in a speech text)
    let before = engine.renders;
    run(10);
    expect(engine.renders - before).toBe(10);

    engine.level = 1e-6; // -120 dBFS: a reverb tail
    send({ type: 'noteOff', channel: 0, note: 60 });
    run(4 * BLOCKS_PER_SECOND);
    before = engine.renders;
    run(10);
    expect(engine.renders - before).toBe(10);

    engine.level = 0;
    run(3 * BLOCKS_PER_SECOND);
    before = engine.renders;
    run(10);
    expect(engine.renders - before).toBe(0);
  });

  it('a note queued ahead still keys at its own frame after a sleep', () => {
    const { engine, send, run } = wired();
    run(3 * BLOCKS_PER_SECOND);
    const due = now + 0.05;
    send({ type: 'noteOn', channel: 0, note: 62, velocity: 100, time: due });
    expect(engine.keyed).toEqual([]);
    run(Math.ceil((0.05 * RATE) / BLOCK) + 1);
    expect(engine.keyed).toEqual([62]);
  });
});
