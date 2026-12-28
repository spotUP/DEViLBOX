// @vitest-environment node
/**
 * Owner 2026-12-28: "the first rows play silent in duty cycle". Every sample of that song is replaced by a
 * synth, yet each Play parsed the module again for 15 isolation slots and 16 scopes and read every pattern
 * cell for the metadata, all on the audio thread: the output lost 1.0 to 1.6 s over the first rows
 * (AudioContext.playbackStats). A slot or scope that sounds nothing gets no module, and gets one, on main's
 * row, when an instrument sounds again. Real worklet, real libopenmpt.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Slot = { modulePtr: number };
type Proc = {
  handleMessage_: (m: { data: { cmd: string; val?: unknown } }) => void;
  process: (i: unknown[], o: Float32Array[][], p: unknown) => boolean;
  port: { postMessage: (m: { cmd: string; channels?: Int16Array[] }) => void };
  modulePtr: number;
  channels: number;
  isolationSlots: (Slot | null)[];
  oscModules: Slot[] | null;
};
type Lib = Record<
  '_openmpt_module_ext_create_from_memory' | '_openmpt_module_get_pattern_row_channel_command'
  | '_openmpt_module_get_current_order' | '_openmpt_module_get_current_row', (...a: number[]) => number>;

const song = (file: string): ArrayBuffer => {
  const b = readFileSync(join(process.cwd(), file));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const XM = 'public/data/songs/xm/flo boarding - level 1.xm';
const ALL = Array.from({ length: 255 }, (_, i) => i + 1);

describe('Play of a song whose samples are all replaced by synths', () => {
  let Ctor!: new (o: unknown) => Proc;
  let lib!: Lib;
  const calls = { parses: 0, cells: 0 };

  beforeAll(async () => {
    const g = globalThis as Record<string, unknown>;
    g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
    g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
    g.sampleRate = 48000;
    g.currentTime = 0;
    const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
    await import(/* @vite-ignore */ workletPath);
    for (let i = 0; i < 100 && !g.__libopenmptWarmup; i++) await new Promise((r) => setTimeout(r, 100));
    lib = g.__libopenmpt as Lib;
    const create = lib._openmpt_module_ext_create_from_memory;
    lib._openmpt_module_ext_create_from_memory = (...a) => { calls.parses++; return create(...a); };
    const cell = lib._openmpt_module_get_pattern_row_channel_command;
    lib._openmpt_module_get_pattern_row_channel_command = (...a) => { calls.cells++; return cell(...a); };
  }, 60000);

  /** One quantum; `diff` is the largest distance of main + slots from the reference output. */
  const quantum = (p: Proc, ref?: Proc): number => {
    const outs = (): Float32Array[][] => Array.from({ length: 5 }, () => [new Float32Array(128), new Float32Array(128)]);
    const o = outs(), r = outs();
    p.process([], o, {});
    if (!ref) return 0;
    ref.process([], r, {});
    let diff = 0;
    for (let i = 0; i < 128; i++) diff = Math.max(diff, Math.abs(o.reduce((n, out) => n + out[0][i], 0) - r[0][0][i]));
    return diff;
  };
  const start = (p: Proc, silent: number[], slots = 0): void => {
    p.handleMessage_({ data: { cmd: 'setSilentInstruments', val: silent } });
    p.handleMessage_({ data: { cmd: 'load', val: song(XM) } });
    for (let s = 0; s < slots; s++) p.handleMessage_({ data: { cmd: 'addIsolation', val: { slotIndex: s, channelMask: 1 << s } } });
    p.handleMessage_({ data: { cmd: 'unpause' } });
  };

  it('parses the module once and reads no pattern cells, at the first and at the second Play', () => {
    const p = new Ctor({});
    const scopes: Int16Array[][] = [];
    p.port.postMessage = (m) => { if (m.cmd === 'oscData') scopes.push(m.channels!); };
    for (const play of ['first', 'second']) {
      calls.parses = calls.cells = 0;
      start(p, ALL, 4);
      expect(calls, `${play} Play`).toEqual({ parses: 1, cells: 0 });
      p.handleMessage_({ data: { cmd: 'stop' } });
    }
    start(p, ALL, 4);
    (globalThis as Record<string, unknown>).currentTime = 1;
    quantum(p);
    expect(scopes.at(-1)?.map((c) => c.length), 'every channel still has a (flat) scope').toEqual([256, 256, 256, 256]);
  }, 60000);

  it('gives slots and scopes their modules, on main\'s row and with the mix whole, when the samples sound again', () => {
    const p = new Ctor({}), ref = new Ctor({});
    start(p, ALL, 4);
    start(ref, ALL);
    for (let q = 0; q < 300; q++) quantum(p, ref);
    for (const x of [p, ref]) x.handleMessage_({ data: { cmd: 'setSilentInstruments', val: [] } });
    let worst = 0, before = calls.parses, most = 0;
    for (let q = 0; q < 1200; q++) {
      worst = Math.max(worst, quantum(p, ref));
      most = Math.max(most, calls.parses - before);
      before = calls.parses;
    }
    expect(worst, 'main + slots = the mix without slots').toBeLessThan(1e-3);
    expect(most, 'at most one parse per processor in a quantum').toBeLessThanOrEqual(2);
    const made = [...p.isolationSlots.slice(0, 4), ...p.oscModules!];
    expect(made.length).toBe(4 + p.channels);
    for (const m of made) {
      expect(m!.modulePtr).toBeTruthy();
      expect(lib._openmpt_module_get_current_order(m!.modulePtr)).toBe(lib._openmpt_module_get_current_order(p.modulePtr));
      expect(lib._openmpt_module_get_current_row(m!.modulePtr)).toBe(lib._openmpt_module_get_current_row(p.modulePtr));
    }
  }, 60000);

  it('a song with some samples replaced keeps the scopes built at song open', () => {
    const p = new Ctor({});
    p.handleMessage_({ data: { cmd: 'prebuildOsc', val: song(XM) } });
    for (let q = 0; q < 8; q++) quantum(p);
    calls.parses = 0;
    start(p, [1]);
    expect(calls.parses, 'only the main module is parsed').toBe(1);
    expect(p.oscModules?.length).toBe(4);
  }, 60000);
});
