/**
 * A standalone SymphonieSynth keys the template instrument through the real Symphonie worklet + WASM
 * (one-pattern preview song), and an editor edit (volume) changes what the next key renders.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { SYMPHONIE_TEMPLATE_URL, symphonieTemplateInstrumentFrom, symphonieConfigFrom, buildSymphoniePreviewSong } from '../symphonieTemplate';
import type { SymphoniePlaybackData } from '../SymphoniePlaybackData';

const dir = resolve(process.cwd(), 'public/symphonie');

interface Proc {
  initModule(sr: number, wasm: ArrayBuffer | null, js: string | null): Promise<void>;
  loadSong(d: SymphoniePlaybackData): void;
  handleMessage(d: { type: string }): Promise<void>;
  process(i: unknown, o: Float32Array[][]): boolean;
}

async function makeProcessor(): Promise<Proc> {
  let Ctor: (new () => Proc) | null = null;
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: new () => Proc) => { Ctor = c; };
  g.sampleRate = 44100;
  new Function(readFileSync(resolve(dir, 'SymphonieWasm.worklet.js'), 'utf8'))();
  // Load the glue as a CommonJS module so the worklet skips its in-worklet eval.
  const mod: { exports: unknown } = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', readFileSync(resolve(dir, 'SymphonieWasm.js'), 'utf8'))(
    mod, mod.exports, createRequire(import.meta.url), dir, resolve(dir, 'SymphonieWasm.js'));
  g.createSymphonie = mod.exports;
  const p = new Ctor!();
  const wasm = readFileSync(resolve(dir, 'SymphonieWasm.wasm'));
  await p.initModule(44100, wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength), null);
  return p;
}

async function keyRms(p: Proc, song: SymphoniePlaybackData): Promise<{ rms: number; crossings: number }> {
  await p.handleMessage({ type: 'stop' });
  p.loadSong(song);
  await p.handleMessage({ type: 'play' });
  const L = new Float32Array(128), R = new Float32Array(128);
  let sum = 0, crossings = 0, prev = 0;
  for (let b = 0; b < 344; b++) { // ~1 s
    L.fill(0); R.fill(0);
    p.process([], [[L, R]]);
    for (let j = 0; j < 128; j++) {
      const m = L[j] + R[j];
      sum += L[j] * L[j] + R[j] * R[j];
      if ((m > 0) !== (prev > 0)) crossings++;
      prev = m;
    }
  }
  return { rms: Math.sqrt(sum / (344 * 256)), crossings };
}

describe('Symphonie standalone template', () => {
  // The player reads instrument tune at note start (symphonie_player.c pitch = note + inst->tune);
  // instrument volume is stored but never mixed (verbatim ASM port), so a tune edit is the audible proof.
  it('a key plays the template instrument, and a tune edit changes it', async () => {
    const file = readFileSync(resolve(process.cwd(), 'public', SYMPHONIE_TEMPLATE_URL.slice(1)));
    const inst = await symphonieTemplateInstrumentFrom(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
    const p = await makeProcessor();
    const cfg = symphonieConfigFrom(inst);
    const before = await keyRms(p, buildSymphoniePreviewSong({ ...inst, ...cfg }, 2, 24));
    const after = await keyRms(p, buildSymphoniePreviewSong({ ...inst, ...cfg, tune: cfg.tune + 12 }, 2, 24));
    console.log(`[symphonie] template rms=${before.rms.toFixed(4)} zc=${before.crossings}; tune+12 rms=${after.rms.toFixed(4)} zc=${after.crossings} (inst ${inst.name})`);
    expect(before.rms).toBeGreaterThan(0.001);
    expect(after.rms).toBeGreaterThan(0.001);
    expect(after.crossings).toBeGreaterThan(before.crossings * 1.5);
  });
});
