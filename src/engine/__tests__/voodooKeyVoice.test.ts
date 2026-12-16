/**
 * Voodoo Supreme as a standalone keyboard synth: vs_key plays voice 0 through the
 * song's own track parser with the instrument's song setup, note 0 releases it,
 * and an instrument edit is heard.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '../../..');
const TEMPLATE = resolve(ROOT, 'public/templates/voodoo.vss');

/* eslint-disable @typescript-eslint/no-explicit-any */
async function loadModule(): Promise<any> {
  const src = readFileSync(resolve(ROOT, 'public/voodoo/Voodoo.js'), 'utf8');
  // Worker build (ENVIRONMENT=worker): give it the globals a worker has.
  const factory = new Function('self', `${src}\n;return createVoodoo;`)({ location: { href: 'file:///vs/' } });
  return factory({ wasmBinary: readFileSync(resolve(ROOT, 'public/voodoo/Voodoo.wasm')) });
}

function rms(m: any, h: number, buf: number, frames: number): number {
  m._vs_render(h, buf, frames);
  const out = new Float32Array(m.HEAPU8.buffer, buf, frames * 2);
  let sum = 0;
  for (let i = 0; i < out.length; i++) sum += out[i] * out[i];
  return Math.sqrt(sum / out.length);
}

function setParam(m: any, h: number, inst: number, name: string, value: number): void {
  const len = m.lengthBytesUTF8(name) + 1;
  const p = m._malloc(len);
  m.stringToUTF8(name, p, len);
  m._vs_set_instrument_param(h, inst, p, value);
  m._free(p);
}

describe('Voodoo Supreme key voice', () => {
  it('the picker default instrument sounds, note 0 releases, a volume edit changes the level', async () => {
    const m = await loadModule();
    const data = new Uint8Array(readFileSync(TEMPLATE));
    const dp = m._malloc(data.length);
    m.HEAPU8.set(data, dp);
    const h = m._vs_create(dp, data.length, 44100);
    expect(h).not.toBe(0);
    const frames = 4096;
    const buf = m._malloc(frames * 8);

    // WholeSongKeyboardSynth sends instrumentIndex 0 for a new instrument.
    const INST = 0;
    expect(m._vs_key(h, INST, 428)).toBe(1);
    expect(m._vs_key_active(h)).toBe(1);
    rms(m, h, buf, 1024);
    const keyRms = rms(m, h, buf, frames);

    m._vs_key(h, 0, 0);
    rms(m, h, buf, 2048);
    const releaseRms = rms(m, h, buf, frames);

    setParam(m, h, INST, 'volume', 16);
    m._vs_key(h, INST, 428);
    rms(m, h, buf, 1024);
    const editedRms = rms(m, h, buf, frames);

    console.log(`[voodoo key] key=${keyRms.toFixed(5)} release=${releaseRms.toFixed(6)} edited=${editedRms.toFixed(5)}`);
    expect(keyRms).toBeGreaterThan(0.005);
    expect(releaseRms).toBeLessThan(1e-3);
    expect(editedRms).toBeLessThan(keyRms * 0.5);
  });

  // New Song blank: every note is a cut, so the silent capture pass struck no note; the cut's instrument setup is the key's.
  it('a key on the New Song blank (no notes, only cuts) sounds', async () => {
    const m = await loadModule();
    const data = new Uint8Array(readFileSync(resolve(ROOT, 'public/templates/voodoo-blank.vss')));
    const dp = m._malloc(data.length);
    m.HEAPU8.set(data, dp);
    const h = m._vs_create(dp, data.length, 44100);
    expect(h).not.toBe(0);
    const buf = m._malloc(4096 * 8);
    expect(m._vs_key(h, 0, 428)).toBe(1);
    rms(m, h, buf, 1024);
    expect(rms(m, h, buf, 4096)).toBeGreaterThan(0.005);
  });
});
