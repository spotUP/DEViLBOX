// @vitest-environment node
/**
 * A BPM typed while libopenmpt plays (TrackerReplayer.applyLiveTransportBPM -> setTempoFactor ->
 * worklet 'setTempo') must slow every module instance, not only the main one. The main module
 * drives the grid; the dub / isolation / scope instances are what is heard when they exist. Owner
 * 2026-12-18: typed 10 BPM (clamped to 32) on a ProTracker song, the grid scrolled slow but the song
 * played at normal speed, because only the main module took play.tempo_factor.
 *
 * Real worklet + real libopenmpt wasm, driven through process() as the audio thread does. Fails on
 * revert: the other instances stay at factor 1 and run ahead of the main module.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Proc = {
  process: (i: unknown[], o: Float32Array[][], p: unknown) => boolean;
  handleMessage_: (m: { data: { cmd: string; val?: unknown } }) => void;
  modulePtr: number;
  isolationSlots: ({ modulePtr: number } | null)[];
  dubSlots: ({ modulePtr: number } | null)[];
  oscModules: { modulePtr: number }[] | null;
};
type Lib = {
  _openmpt_module_get_current_order: (m: number) => number;
  _openmpt_module_get_current_row: (m: number) => number;
};

const SR = 48000;

describe('libopenmpt tempo factor', () => {
  it('reaches the main, isolation, dub and scope modules, also ones added after it was set', async () => {
    const g = globalThis as Record<string, unknown>;
    let Ctor!: new (o: unknown) => Proc;
    g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
    g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
    g.sampleRate = SR;
    g.currentTime = 0;
    const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
    await import(/* @vite-ignore */ workletPath);

    const p = new Ctor({});
    const file = readFileSync(join(process.cwd(), 'public/data/songs/chuck-biscuits/chiptracker.cba'));
    const buf = (): ArrayBuffer => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    for (let i = 0; i < 100; i++) {
      try { p.handleMessage_({ data: { cmd: 'play', val: buf() } }); } catch { /* wasm not up yet */ }
      if (p.modulePtr) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(p.modulePtr).toBeTruthy();

    let q = 0;
    const run = (seconds: number): void => {
      const end = q + Math.floor((SR * seconds) / 128);
      for (; q < end; q++) {
        g.currentTime = (q * 128) / SR;
        const o: Float32Array[][] = Array.from({ length: 24 }, () => [new Float32Array(128), new Float32Array(128)]);
        p.process([], o, {});
      }
    };

    p.handleMessage_({ data: { cmd: 'enableOsc' } });
    p.handleMessage_({ data: { cmd: 'addIsolation', val: { slotIndex: 0, channelMask: 0b10 } } });
    run(0.5);
    // 32 BPM typed on a 125 BPM song: the factor applyLiveTransportBPM sends.
    p.handleMessage_({ data: { cmd: 'setTempo', val: 32 / 125 } });
    // A dub send switched on after the tempo was typed joins at the typed tempo.
    p.handleMessage_({ data: { cmd: 'dubChannelEnable', val: { channel: 2 } } });
    const lib = g.__libopenmpt as Lib;
    // Song position in rows (order * 64 + row); position_seconds counts rendered time, not song time.
    const at = (m: number): number => lib._openmpt_module_get_current_order(m) * 64 + lib._openmpt_module_get_current_row(m);
    const mainBefore = at(p.modulePtr);
    run(4);

    const mainAdvance = at(p.modulePtr) - mainBefore;
    // 125 BPM speed 6 is ~8.3 rows/s: 4 s at factor 0.256 is ~8.5 rows, at factor 1 ~33.
    expect(mainAdvance, 'main module runs at the typed tempo').toBeLessThan(16);
    expect(mainAdvance, 'main module still plays').toBeGreaterThan(2);

    const others: Record<string, number | undefined> = {
      isolation: p.isolationSlots[0]?.modulePtr,
      dub: p.dubSlots[2]?.modulePtr,
      scope: p.oscModules?.[0]?.modulePtr,
    };
    // Isolation / dub slots are refused on a build without Module.wasmTable; the scope always exists.
    expect(others.scope, 'scope module exists').toBeTruthy();
    for (const [name, ptr] of Object.entries(others)) {
      if (!ptr) continue;
      expect(Math.abs(at(ptr) - at(p.modulePtr)), `${name} is on the main module's row`).toBeLessThanOrEqual(1);
    }
  }, 60000);
});
