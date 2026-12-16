import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { MONK_PARAMS, DEFAULT_MONK } from '../monkParams';
import { MONK_PRESETS } from '../monkPresets';

const dir = resolve(__dirname, '../../../../public/monk');

interface MonkModule {
  _monk_create(sr: number): number;
  _monk_get_num_params(): number;
  _monk_get_param(i: number): number;
  _monk_set_param(i: number, v: number): void;
  _monk_note_on(note: number, vel: number): void;
  _monk_process(l: number, r: number, n: number): void;
  _malloc(n: number): number;
  HEAPF32: Float32Array;
}

async function loadMonk(): Promise<MonkModule> {
  const js = readFileSync(resolve(dir, 'Monk.js'), 'utf8');
  const factory = new Function(`${js}\nreturn createMonk;`)() as (o: object) => Promise<MonkModule>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'Monk.wasm')) });
}

describe('Monk parameter table and singer presets', () => {
  it('matches the engine defaults and clamps out-of-range values', async () => {
    const m = await loadMonk();
    expect(m._monk_create(48000)).toBe(0);
    expect(m._monk_get_num_params()).toBe(MONK_PARAMS.length);
    expect(MONK_PARAMS.map((_, i) => m._monk_get_param(i))).toEqual(DEFAULT_MONK.params);
    m._monk_set_param(10, 99);
    expect(m._monk_get_param(10)).toBe(10);
    m._monk_set_param(0, -5);
    expect(m._monk_get_param(0)).toBe(0);
  });

  it('has the twelve singers, all in range, and Jerry sings at a sane level', async () => {
    expect(MONK_PRESETS.map(p => p.name)).toEqual(
      ['Jerry', 'Guppo', 'Philip', 'Suze', 'Gerald', 'Bess', 'EeOo', 'Snider', 'Fipsy', 'Peppo', 'Marley', 'Razor']);
    for (const preset of MONK_PRESETS) {
      preset.values.forEach((v, i) => {
        expect(v, `${preset.name} ${MONK_PARAMS[i].key}`).toBeGreaterThanOrEqual(MONK_PARAMS[i].min);
        expect(v, `${preset.name} ${MONK_PARAMS[i].key}`).toBeLessThanOrEqual(MONK_PARAMS[i].max);
      });
    }
    expect(MONK_PRESETS[2].values[10]).toBe(9); // Philip: 0.9 -> 9 unison voices

    const m = await loadMonk();
    m._monk_create(48000);
    MONK_PRESETS[0].values.forEach((v, i) => m._monk_set_param(i, v));
    m._monk_note_on(57, 100);
    const n = 128;
    const l = m._malloc(n * 4), r = m._malloc(n * 4);
    let sum = 0, peak = 0, count = 0;
    for (let b = 0; b < 375; b++) { // 1 s
      m._monk_process(l, r, n);
      const out = m.HEAPF32.subarray(l >> 2, (l >> 2) + n);
      for (const s of out) { sum += s * s; peak = Math.max(peak, Math.abs(s)); count++; }
    }
    const rmsDb = 10 * Math.log10(sum / count);
    expect(rmsDb).toBeGreaterThan(-40); // host test measured about -20 dBFS
    expect(peak).toBeLessThan(1);
  });
});
