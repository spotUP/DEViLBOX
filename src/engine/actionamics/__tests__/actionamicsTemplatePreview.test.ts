/**
 * A bank-preset Actionamics instrument in an empty song: the key plays the template module's one note
 * through the real Actionamics worklet + WASM with the preset's keys written into instrument 0, and an
 * editor edit (Attack End Volume) changes what the next key renders.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { ACTIONAMICS_TEMPLATE_URL, buildActionamicsPreviewModule } from '../actionamicsTemplate';
import { actionamicsTransform } from '../ActionamicsEngine';
import { ACTIONAMICS_PRESETS } from '@/constants/presets/nostalgicplayer/actionamicsPresets';

const dir = resolve(process.cwd(), 'public/actionamics');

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
  new Function(readFileSync(resolve(dir, 'Actionamics.worklet.js'), 'utf8'))();
  const mod: { exports: unknown } = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', actionamicsTransform(readFileSync(resolve(dir, 'Actionamics.js'), 'utf8')))(
    mod, mod.exports, createRequire(import.meta.url), dir, resolve(dir, 'Actionamics.js'));
  g.createActionamics = mod.exports;
  const p = new Ctor!();
  const wasm = readFileSync(resolve(dir, 'Actionamics.wasm'));
  await p.handleMessage({ type: 'init', sampleRate: 44100, wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength), jsCode: null });
  return p;
}

async function keyRms(p: Proc, module: Uint8Array, params: Record<string, unknown>): Promise<number> {
  await p.handleMessage({ type: 'loadModule', moduleData: module.slice().buffer });
  for (const [param, value] of Object.entries(params)) {
    if (typeof value === 'number') await p.handleMessage({ type: 'setInstrumentParam', instrument: 0, param, value });
  }
  await p.handleMessage({ type: 'play' });
  const L = new Float32Array(128), R = new Float32Array(128);
  let sum = 0;
  for (let b = 0; b < 344; b++) { // ~1 s
    L.fill(0); R.fill(0);
    p.process([], [[L, R]]);
    for (let j = 0; j < 128; j++) sum += L[j] * L[j] + R[j] * R[j];
  }
  return Math.sqrt(sum / (344 * 256));
}

describe('Actionamics bank preset with no song', () => {
  it('a key plays the preset, and an Attack End Volume edit changes it', async () => {
    const preset = ACTIONAMICS_PRESETS.find((x) => x.name === 'Solid Sub Bass')!;
    const template = new Uint8Array(readFileSync(resolve(process.cwd(), 'public', ACTIONAMICS_TEMPLATE_URL.slice(1))));
    const module = buildActionamicsPreviewModule(template, 60 - 11);
    const p = await makeProcessor();
    const before = await keyRms(p, module, preset.params);
    const after = await keyRms(p, module, { ...preset.params, attackEndVolume: 16, decayEndVolume: 12 });
    console.log(`[actionamics] Solid Sub Bass rms=${before.toFixed(4)}; attackEndVolume 16 rms=${after.toFixed(4)}`);
    expect(before).toBeGreaterThan(0.001);
    expect(after).toBeGreaterThan(0.0001);
    expect(after).toBeLessThan(before * 0.6);
  });
});
