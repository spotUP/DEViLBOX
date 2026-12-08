/**
 * Buzzic as a standalone keyboard synth: buz_key renders one note of the instrument through the
 * song's own note routine (b1_note / b2_note with the key's note), period 0 cuts it, and a key
 * volume edit is heard on the next key.
 *
 * Fixture: the owner's attacktrack.buz2 (not in the repo; the test skips when it is absent).
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '../../..');
const SONG = '/Users/spot/Desktop/Selecta-new-formats/attacktrack.buz2';

/* eslint-disable @typescript-eslint/no-explicit-any */
async function loadModule(): Promise<any> {
  const src = readFileSync(resolve(ROOT, 'public/buz/Buz.js'), 'utf8');
  // Worker build (ENVIRONMENT=worker): give it the globals a worker has.
  const factory = new Function('self', `${src}\n;return createBuz;`)({ location: { href: 'file:///buz/' } });
  return factory({ wasmBinary: readFileSync(resolve(ROOT, 'public/buz/Buz.wasm')) });
}

function rms(m: any, buf: number, frames: number): number {
  const got = m._buz_render(buf, frames);
  const out = new Float32Array(m.HEAPU8.buffer, buf, got * 2);
  let sum = 0;
  for (let i = 0; i < out.length; i++) sum += out[i] * out[i];
  return Math.sqrt(sum / Math.max(1, out.length));
}

describe('Buzzic key voice', () => {
  it.skipIf(!existsSync(SONG))('a key sounds, period 0 cuts, a volume edit changes the level', async () => {
    const m = await loadModule();
    const data = new Uint8Array(readFileSync(SONG));
    const dp = m._malloc(data.length);
    m.HEAPU8.set(data, dp);
    expect(m._buz_open(dp, data.length)).toBe(1);
    m._free(dp);
    expect(m._buz_instrument_count()).toBeGreaterThan(0);
    const frames = 4096;
    const buf = m._malloc(frames * 8);

    // Instrument 0 is what a new instrument sends; the picker default must sound.
    expect(m._buz_key(0, 428)).toBe(1);
    expect(m._buz_key_active()).toBe(1);
    const keyRms = rms(m, buf, frames);

    m._buz_key(0, 0);
    const releaseRms = rms(m, buf, frames);

    m._buz_set_key_volume(0, 10);
    m._buz_key(0, 428);
    const editedRms = rms(m, buf, frames);

    console.log(`[buz key] key=${keyRms.toFixed(5)} release=${releaseRms.toFixed(6)} edited=${editedRms.toFixed(5)}`);
    expect(keyRms).toBeGreaterThan(0.005);
    expect(releaseRms).toBe(0);
    expect(editedRms).not.toBeCloseTo(keyRms, 4);
  });
});
