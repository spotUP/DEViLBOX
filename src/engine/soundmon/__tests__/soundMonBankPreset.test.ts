/**
 * A SoundMon bank preset in an empty song: the key plays the standalone one-instrument module on the
 * replayer's preview voice (real SoundMon worklet + WASM) with the preset's sm_set_instrument_param keys
 * applied, and an editor edit (Volume) changes what the next key renders.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { soundmonTransform } from '../SoundMonEngine';
import { exportSongToSoundMon } from '@/lib/export/soundMonExport';
import { DEFAULT_SOUNDMON } from '@/types/instrument/defaults';
import { noteToBpNote } from '@/lib/import/formats/SoundMonNotes';
import { SOUND_MON_PRESETS } from '@/constants/presets/nostalgicplayer/soundMonPresets';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const dir = resolve(process.cwd(), 'public/soundmon');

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
  new Function(readFileSync(resolve(dir, 'SoundMon.worklet.js'), 'utf8'))();
  const mod: { exports: unknown } = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', soundmonTransform(readFileSync(resolve(dir, 'SoundMon.js'), 'utf8')))(
    mod, mod.exports, createRequire(import.meta.url), dir, resolve(dir, 'SoundMon.js'));
  g.createSoundMon = mod.exports;
  const p = new Ctor!();
  const wasm = readFileSync(resolve(dir, 'SoundMon.wasm'));
  await p.handleMessage({ type: 'init', sampleRate: 44100, wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength), jsCode: null });
  return p;
}

async function keyRms(p: Proc, module: ArrayBuffer, params: Record<string, number>): Promise<number> {
  await p.handleMessage({ type: 'loadModule', moduleData: module.slice(0), keyboardOnly: true });
  for (const [param, value] of Object.entries(params)) await p.handleMessage({ type: 'setInstrumentParam', instrument: 0, param, value });
  await p.handleMessage({ type: 'previewNoteOn', instrument: 1, note: noteToBpNote(60 - 11) });
  const L = new Float32Array(128), R = new Float32Array(128);
  let sum = 0;
  for (let b = 0; b < 172; b++) { // ~0.5 s
    L.fill(0); R.fill(0);
    p.process([], [[L, R]]);
    for (let j = 0; j < 128; j++) sum += L[j] * L[j] + R[j] * R[j];
  }
  await p.handleMessage({ type: 'previewNoteOff' });
  return Math.sqrt(sum / (172 * 256));
}

describe('SoundMon bank preset with no song', () => {
  it('a key plays the preset, and a Volume edit changes it', async () => {
    const preset = SOUND_MON_PRESETS[0];
    const inst = { id: 1, name: preset.name, type: 'synth', synthType: 'SoundMonWasmSynth', soundMon: DEFAULT_SOUNDMON };
    const { data } = exportSongToSoundMon({ instruments: [inst], patterns: [], songPositions: [] } as unknown as TrackerSong);
    const module = await data.arrayBuffer();
    const p = await makeProcessor();
    const before = await keyRms(p, module, preset.params);
    const after = await keyRms(p, module, { ...preset.params, volume: 16 });
    console.log(`[soundmon] ${preset.name} rms=${before.toFixed(4)}; volume 16 rms=${after.toFixed(4)}`);
    expect(before).toBeGreaterThan(0.001);
    expect(after).toBeGreaterThan(0.0001);
    expect(after).toBeLessThan(before * 0.6);
  });
});
