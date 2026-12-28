// @vitest-environment node
/**
 * Duty Cycle (16 channels, every sample replaced by a synth) spent 105 ms of each audio-thread second in
 * libopenmpt (get_audio_worklet_profile, 2026-12-28): the module is only the clock there, yet 15 isolation
 * slots each rendered a full copy of it, all silence. A slot that sounds no instrument must not be
 * rendered, its output stays zero, and it must be back on main's row when an instrument sounds again.
 * Real worklet, real libopenmpt.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Slot = { modulePtr: number; rest: number };
type Proc = {
  handleMessage_: (m: { data: { cmd: string; val?: unknown } }) => void;
  process: (i: unknown[], o: Float32Array[][], p: unknown) => boolean;
  modulePtr: number;
  isolationSlots: (Slot | null)[];
};
type Lib = {
  _openmpt_module_read_float_stereo: (...a: number[]) => number;
  _openmpt_module_get_current_order: (m: number) => number;
  _openmpt_module_get_current_row: (m: number) => number;
};

describe('isolation slot that sounds no instrument', () => {
  it('is not rendered, stays silent, and rejoins main when an instrument sounds again', async () => {
    const g = globalThis as Record<string, unknown>;
    let Ctor!: new (o: unknown) => Proc;
    g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
    g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
    g.sampleRate = 48000;
    g.currentTime = 0;
    const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
    await import(/* @vite-ignore */ workletPath);
    for (let i = 0; i < 100 && !g.__libopenmpt; i++) await new Promise((r) => setTimeout(r, 100));
    const lib = g.__libopenmpt as Lib;

    const file = readFileSync(join(process.cwd(), 'public/data/songs/chuck-biscuits/chiptracker.cba'));
    const p = new Ctor({});
    p.handleMessage_({ data: { cmd: 'play', val: file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) } });
    expect(p.modulePtr).toBeTruthy();
    p.handleMessage_({ data: { cmd: 'addIsolation', val: { slotIndex: 0, channelMask: 0b01 } } });
    p.handleMessage_({ data: { cmd: 'addIsolation', val: { slotIndex: 1, channelMask: 0b10 } } });
    expect(p.isolationSlots[0], 'this libopenmpt build makes isolation slots').toBeTruthy();

    const reads = new Map<number, number>();
    const real = lib._openmpt_module_read_float_stereo;
    lib._openmpt_module_read_float_stereo = (...a: number[]) => { reads.set(a[0], (reads.get(a[0]) ?? 0) + 1); return real(...a); };
    let slotPeak = 0;
    const run = (quanta: number): void => {
      for (let q = 0; q < quanta; q++) {
        const o = Array.from({ length: 5 }, () => [new Float32Array(128), new Float32Array(128)]);
        p.process([], o, {});
        for (const s of [1, 2]) for (const ch of o[s]) for (const v of ch) slotPeak = Math.max(slotPeak, Math.abs(v));
      }
    };
    const slotReads = (): number => p.isolationSlots.reduce((n, s) => n + (s ? reads.get(s.modulePtr) ?? 0 : 0), 0);

    run(200);
    expect(slotReads(), 'a slot with instruments renders').toBeGreaterThanOrEqual(400);
    expect(slotPeak, 'and sounds').toBeGreaterThan(0);

    // Every instrument replaced by a synth: nothing of the module sounds.
    p.handleMessage_({ data: { cmd: 'setSilentInstruments', val: Array.from({ length: 255 }, (_, i) => i + 1) } });
    run(3000); // ringing notes end, then one second of exact silence
    reads.clear(); slotPeak = 0;
    run(100);
    expect(reads.get(p.modulePtr), 'main is still the clock').toBeGreaterThanOrEqual(100);
    expect(slotReads(), 'silent slots are not rendered').toBe(0);
    expect(slotPeak).toBe(0);

    p.handleMessage_({ data: { cmd: 'setSilentInstruments', val: [] } });
    for (const s of p.isolationSlots) {
      if (!s) continue;
      expect(lib._openmpt_module_get_current_order(s.modulePtr), 'slot is on main\'s order').toBe(lib._openmpt_module_get_current_order(p.modulePtr));
      expect(lib._openmpt_module_get_current_row(s.modulePtr), 'slot is on main\'s row').toBe(lib._openmpt_module_get_current_row(p.modulePtr));
    }
    reads.clear();
    run(100);
    expect(slotReads(), 'slots render again').toBeGreaterThanOrEqual(200);
    lib._openmpt_module_read_float_stereo = real;
  }, 60000);
});
