/**
 * Ron Klaren as a standalone keyboard synth: rk_key plays voice 0 through the
 * song's own track parser, note 0 cuts it, and an instrument edit is heard.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '../../..');
const TEMPLATE = resolve(ROOT, 'public/templates/ronklaren.rk');

/* eslint-disable @typescript-eslint/no-explicit-any */
async function loadModule(): Promise<any> {
  const src = readFileSync(resolve(ROOT, 'public/ronklaren/RonKlaren.js'), 'utf8');
  // Worker build (ENVIRONMENT=worker): give it the globals a worker has.
  const factory = new Function('self', `${src}\n;return createRonKlaren;`)({ location: { href: 'file:///rk/' } });
  return factory({ wasmBinary: readFileSync(resolve(ROOT, 'public/ronklaren/RonKlaren.wasm')) });
}

function rms(m: any, h: number, buf: number, frames: number): number {
  m._rk_render(h, buf, frames);
  const out = new Float32Array(m.HEAPU8.buffer, buf, frames * 2);
  let sum = 0;
  for (let i = 0; i < out.length; i++) sum += out[i] * out[i];
  return Math.sqrt(sum / out.length);
}

function setParam(m: any, h: number, inst: number, name: string, value: number): void {
  const len = m.lengthBytesUTF8(name) + 1;
  const p = m._malloc(len);
  m.stringToUTF8(name, p, len);
  m._rk_set_instrument_param(h, inst, p, value);
  m._free(p);
}

describe('Ron Klaren key voice', () => {
  it('a key sounds, note 0 releases, an envelope edit changes the level', async () => {
    const m = await loadModule();
    const data = new Uint8Array(readFileSync(TEMPLATE));
    const dp = m._malloc(data.length);
    m.HEAPU8.set(data, dp);
    const h = m._rk_create(dp, data.length, 44100);
    expect(h).not.toBe(0);
    const frames = 8192;
    const buf = m._malloc(frames * 8);

    // Instrument 0 of every real Ron Klaren song is the empty slot (all envelope points 0):
    // measure instrument 5, a looping synthesis voice that sustains at envelope point 24.
    const INST = 5;
    expect(m._rk_key(h, INST, 428)).toBe(1);
    expect(m._rk_key_active(h)).toBe(1);
    // Let the envelope reach its sustain point (the decay steps once per tick).
    const settle = () => { for (let i = 0; i < 16; i++) rms(m, h, buf, frames); };
    settle();
    const keyRms = rms(m, h, buf, frames);

    m._rk_key(h, INST, 0);
    rms(m, h, buf, 2048);
    const releaseRms = rms(m, h, buf, frames);

    for (let i = 0; i < 4; i++) setParam(m, h, INST, `adsrPoint${i}`, 8);
    m._rk_key(h, INST, 428);
    settle();
    const editedRms = rms(m, h, buf, frames);

    console.log(`[ronklaren key] key=${keyRms.toFixed(5)} release=${releaseRms.toFixed(6)} edited=${editedRms.toFixed(5)}`);
    expect(keyRms).toBeGreaterThan(0.005);
    expect(releaseRms).toBeLessThan(1e-3);
    expect(editedRms).toBeLessThan(keyRms * 0.5);
  });

  it('the picker default instrument (index 0, the empty slot) sounds on a key', async () => {
    const m = await loadModule();
    const data = new Uint8Array(readFileSync(TEMPLATE));
    const dp = m._malloc(data.length);
    m.HEAPU8.set(data, dp);
    const h = m._rk_create(dp, data.length, 44100);
    const frames = 8192;
    const buf = m._malloc(frames * 8);
    // WholeSongKeyboardSynth sends instrumentIndex 0 for a new instrument; slot 0 is empty,
    // so the key plays the lowest filled slot (slot 1 of the template, a one-shot sample: measure
    // the first block).
    expect(m._rk_key(h, 0, 428)).toBe(1);
    const keyRms = rms(m, h, buf, frames);
    console.log(`[ronklaren key] picker default key=${keyRms.toFixed(5)}`);
    expect(keyRms).toBeGreaterThan(0.005);
  });
});
