/**
 * AProSys keyboard voice (owner 2026-12-20, cliffs.aps: "only the sample insrtument plays").
 *
 * An instrument whose sample record is kind 3, 4 or 5 makes its sound in the player, tick by tick, so the parser had no
 * sample for it and left a silent placeholder. Its key now runs on a parked second AProSys player (nuade-wasm patch
 * 0009). Measured on the real Nuade.wasm: each such instrument sounds, steady waves at the
 * pitch of the key, and it is silent before a key and after the release.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '../nuade/nuadeHeadless';
import { cstr, heapBytes } from '../nuade/nuadeModule';
import { parseAProSysFile } from '@/lib/import/formats/AProSysParser';
import { dedicatedEngineSynthType } from '@/lib/import/parsers/withFallback';

const FOLDER = join(__dirname, '../../../public/data/songs/aprosys/Petter A. Urkedal');
const RATE = 48000;
const C2 = 24; // the player's period table entry 428
const LONGEST_RELEASE_SECONDS = 6; // cliffs 4 and 7: 16 steps of 16 ticks, 5.1 s
const PAULA_HZ = 3546895;

function render(nu: NuadeHeadless, frames: number): Float32Array {
  const m = nu.m;
  const block = 1024;
  const ptr = m._malloc(block * 2 * 4);
  const left: number[] = [];
  while (left.length < frames) {
    const n = m._nw_key_render(ptr, block);
    const out = m.HEAPF32.subarray(ptr >> 2, (ptr >> 2) + n * 2);
    for (let i = 0; i < block; i++) left.push(out[i * 2] ?? 0);
  }
  m._free(ptr);
  return Float32Array.from(left);
}
const rms = (a: Float32Array): number => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

/** Cycle length in output samples: the first autocorrelation peak near the highest one. */
function cycle(wave: Float32Array): number {
  // Some waves sit off the zero line, and their autocorrelation would never cross zero.
  const mean = wave.reduce((s, v) => s + v, 0) / wave.length;
  const a = wave.map((v) => v - mean);
  const at = (lag: number): number => {
    let s = 0;
    for (let i = 0; i < 4000; i++) s += a[i]! * a[i + lag]!;
    return s;
  };
  const c = Array.from({ length: 1000 }, (_, lag) => at(lag));
  let lag = 1;
  while (c[lag]! > 0) lag++;
  const top = Math.max(...c.slice(lag));
  while (c[lag]! < 0.9 * top || c[lag]! < c[lag + 1]!) lag++;
  return lag;
}

async function open(file: string) {
  const bytes = new Uint8Array(readFileSync(join(FOLDER, file)));
  const song = parseAProSysFile(bytes.slice().buffer, file);
  const nu = await NuadeHeadless.create(RATE);
  const m = nu.m;
  expect(m._nw_key_open(heapBytes(m, bytes), bytes.length, cstr(m, file), cstr(m, 'aprosys'), 0)).toBe(0);
  return { nu, m, song };
}

describe.each([
  ['cliffs.aps', [1, 2, 3, 4, 6, 7, 8]],
  ['slowevolution.aps', [5, 6, 7, 8, 9]],
  ['simplemelody.aps', [1, 2, 3]],
])('AProSys keyboard voice, %s', (file, generated) => {
  it('every instrument without a sample has the voice, and the import keeps it', async () => {
    const { song } = await open(file);
    const voiced = song.instruments.filter((i) => i.synthType === 'AProSysSynth');
    expect(voiced.map((i) => i.id)).toEqual(generated);
    for (const i of voiced) expect(dedicatedEngineSynthType(i)).toBe('AProSysSynth');
  });

  it('each one sounds on a key, and nothing plays before a key or after the release', { timeout: 120_000 }, async () => {
    const { nu, m } = await open(file);
    expect(rms(render(nu, RATE / 2))).toBe(0);
    for (const id of generated) {
      expect(m._nw_key_on(id - 1, C2), `instrument ${id}`).toBe(1);
      const level = rms(render(nu, RATE / 2));
      expect(level, `instrument ${id}`).toBeGreaterThan(1e-4);
      m._nw_key_off();
      render(nu, RATE * LONGEST_RELEASE_SECONDS);
      expect(rms(render(nu, RATE / 10)), `instrument ${id} after release`).toBe(0);
    }
  });
});

describe('AProSys keyboard voice, pitch', () => {
  // [song, instrument, bytes in one cycle of its wave]
  it.each([
    ['cliffs.aps', 1, 32],
    ['cliffs.aps', 2, 32],
    ['simplemelody.aps', 1, 64],
  ])('%s instrument %i plays its wave at the period of the key', async (file, id, bytes) => {
    const { nu, m } = await open(file);
    for (const [note, period] of [[C2, 428], [C2 + 12, 214]] as const) {
      m._nw_key_on(id - 1, note);
      const heard = cycle(render(nu, 12000).slice(3000));
      m._nw_key_off();
      render(nu, 4800);
      const expected = (bytes * period * RATE) / PAULA_HZ;
      expect(Math.abs(heard / expected - 1), `${heard} against ${expected}`).toBeLessThan(0.02);
    }
  });
});
