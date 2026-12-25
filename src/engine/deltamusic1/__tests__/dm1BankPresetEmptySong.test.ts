/**
 * A Delta Music 1 bank-preset instrument (DeltaMusic1WasmSynth) in an empty song: the key plays the
 * DeltaMusic1Exporter's one-instrument copy of the instrument through the real worklet + WASM
 * (dm1_preview_note) with the preset's keys written onto that copy, and an editor edit (volume) changes
 * what the next key renders.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import type { InstrumentConfig } from '@/types/instrument';
import { DEFAULT_DELTAMUSIC1 } from '@/types/instrument/defaults';
import { inlineWorkletImports } from '@/engine/__tests__/workletHarness';
import { exportDeltaMusic1 } from '@/lib/export/DeltaMusic1Exporter';
import { previewSong } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { DELTA_MUSIC_1_PRESETS } from '@/constants/presets/nostalgicplayer/deltaMusic1Presets';
import { deltamusic1Transform } from '../DeltaMusic1Engine';
import { dm1NoteForKey } from '../dm1KeyNote';

const dir = resolve(process.cwd(), 'public/deltamusic1');

interface Proc {
  handleMessage(d: Record<string, unknown>): Promise<void>;
  process(i: unknown, o: Float32Array[][]): boolean;
}

async function makeProcessor(): Promise<Proc> {
  let Ctor: (new () => Proc) | null = null;
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: new () => Proc) => { Ctor = c; };
  g.sampleRate = 44100;
  new Function(inlineWorkletImports(readFileSync(resolve(dir, 'DeltaMusic1.worklet.js'), 'utf8'), 'deltamusic1'))();
  const mod: { exports: unknown } = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', deltamusic1Transform(readFileSync(resolve(dir, 'DeltaMusic1.js'), 'utf8')))(
    mod, mod.exports, createRequire(import.meta.url), dir, resolve(dir, 'DeltaMusic1.js'));
  g.createDeltaMusic1 = mod.exports;
  const p = new Ctor!();
  const wasm = readFileSync(resolve(dir, 'DeltaMusic1.wasm'));
  await p.handleMessage({ type: 'init', sampleRate: 44100, wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength), jsCode: null });
  return p;
}

/** One key on the config copy, as DeltaMusic1Synth plays it with no song loaded. */
async function keyRms(p: Proc, copy: ArrayBuffer, params: Record<string, number>): Promise<number> {
  await p.handleMessage({ type: 'previewLoad', buffer: copy.slice(0) });
  for (const [param, value] of Object.entries(params)) {
    await p.handleMessage({ type: 'setInstrumentParam', preview: true, instrument: 0, param, value });
  }
  await p.handleMessage({ type: 'noteOn', instrument: 0, note: dm1NoteForKey(48) });
  const L = new Float32Array(128), R = new Float32Array(128);
  let sum = 0;
  for (let b = 0; b < 344; b++) { // ~1 s
    L.fill(0); R.fill(0);
    p.process([], [[L, R]]);
    for (let j = 0; j < 128; j++) sum += L[j] * L[j] + R[j] * R[j];
  }
  await p.handleMessage({ type: 'noteOff' });
  return Math.sqrt(sum / (344 * 256));
}

describe('Delta Music 1 bank preset with no song', () => {
  it('a key plays the preset, and a volume edit changes it', async () => {
    const preset = DELTA_MUSIC_1_PRESETS[0];
    const inst = {
      id: 1, name: preset.name, type: 'synth', synthType: 'DeltaMusic1WasmSynth', parameters: preset.params,
      effects: [], volume: 0, pan: 0, deltaMusic1: { ...DEFAULT_DELTAMUSIC1 },
    } as unknown as InstrumentConfig;
    const copy = await (await exportDeltaMusic1(previewSong(inst))).data.arrayBuffer();
    const p = await makeProcessor();
    const before = await keyRms(p, copy, preset.params);
    const after = await keyRms(p, copy, { ...preset.params, volume: 8 });
    console.log(`[dm1] ${preset.name} rms=${before.toFixed(4)}; volume 8 rms=${after.toFixed(4)}`);
    expect(before).toBeGreaterThan(0.001);
    expect(after).toBeGreaterThan(0.0001);
    expect(after).toBeLessThan(before * 0.8); // measured 0.2915 -> 0.1960: the edit is heard
  });
});
