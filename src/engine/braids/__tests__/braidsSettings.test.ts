import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { BRAIDS_CONFIG_KEYS, BRAIDS_SETTINGS, DEFAULT_BRAIDS, type BraidsConfig } from '../BraidsSynth';
import { BRAIDS_NKS_PARAMETERS } from '@/midi/performance/synthParameterMaps';

const dir = resolve(__dirname, '../../../../public/braids');

interface BraidsModule {
  _braids_create(sr: number): number;
  _braids_get_num_params(): number;
  _braids_get_param(h: number, i: number): number;
  _braids_set_param(h: number, i: number, v: number): void;
  _braids_note_on(h: number, note: number, vel: number): void;
  _braids_process(h: number, l: number, r: number, n: number): void;
  _malloc(n: number): number;
  HEAPF32: Float32Array;
}

async function loadBraids(): Promise<BraidsModule> {
  const js = readFileSync(resolve(dir, 'Braids.js'), 'utf8');
  const factory = new Function(`${js}\nreturn createBraids;`)() as (o: object) => Promise<BraidsModule>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'Braids.wasm')) });
}

const N = 4096;

/** Classic Saw (model 10), one note, first N samples with the config overrides applied. */
function render(m: BraidsModule, note: number, over: Partial<BraidsConfig>): Float32Array {
  const h = m._braids_create(48000);
  const cfg = { ...DEFAULT_BRAIDS, model: 10, ...over };
  BRAIDS_CONFIG_KEYS.forEach((k, i) => m._braids_set_param(h, i, cfg[k]));
  m._braids_note_on(h, note, 100);
  const l = m._malloc(N * 4), r = m._malloc(N * 4);
  m._braids_process(h, l, r, N);
  return m.HEAPF32.slice(l >> 2, (l >> 2) + N);
}

const diff = (a: Float32Array, b: Float32Array) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0);

/** Per setting: a non-default value plus the context it needs to be audible (note 61 is off the Ionian scale). */
const CASES: Record<string, { note?: number; base?: Partial<BraidsConfig>; set: Partial<BraidsConfig> }> = {
  bits: { set: { bits: 0 } },
  rate: { set: { rate: 0 } },
  adAttack: { base: { adTimbre: 1 }, set: { adAttack: 1, adTimbre: 1 } },
  adDecay: { base: { adTimbre: 1 }, set: { adDecay: 1, adTimbre: 1 } },
  adFm: { set: { adFm: 1 } },
  adTimbre: { set: { adTimbre: 1 } },
  adColor: { base: { model: 11 }, set: { model: 11, adColor: 1 } },
  adVca: { set: { adVca: 1 } },
  pitchRange: { set: { pitchRange: 1 } },
  octave: { set: { octave: 1 } },
  scale: { note: 61, set: { scale: 2 / 48 } },
  root: { note: 61, base: { scale: 2 / 48 }, set: { scale: 2 / 48, root: 1 / 11 } },
  flatten: { note: 108, set: { flatten: 1 } },  // the flatten curve bends the top and bottom of the range
  // Upstream drift is a random temperature wander that moves about once per 16 s, so a short render cannot show it.
  drift: { set: { drift: 1 } },
  signature: { set: { signature: 1 } },
  trigDelay: { set: { trigDelay: 1 } },
};

describe('Braids upstream settings', () => {
  it('every setting has a config key, a WASM parameter and an NKS entry', async () => {
    const m = await loadBraids();
    expect(m._braids_get_num_params()).toBe(BRAIDS_CONFIG_KEYS.length);
    const nks = BRAIDS_NKS_PARAMETERS.map((p) => p.id);
    for (const { key } of BRAIDS_SETTINGS) {
      expect(BRAIDS_CONFIG_KEYS).toContain(key);
      expect(nks).toContain(`braids.${key}`);
      expect(CASES[key]).toBeDefined();
    }
    const h = m._braids_create(48000);
    BRAIDS_CONFIG_KEYS.forEach((k, i) => expect(m._braids_get_param(h, i)).toBeCloseTo(DEFAULT_BRAIDS[k], 5));
  });

  it.each(BRAIDS_SETTINGS.map((s) => s.key).filter((k) => k !== 'drift'))('%s changes the rendered output', async (key) => {
    const m = await loadBraids();
    const c = CASES[key];
    const note = c.note ?? 60;
    const base = render(m, note, c.base ?? {});
    expect(diff(base, render(m, note, c.base ?? {}))).toBe(0);  // deterministic, so any change is the setting's
    expect(diff(base, render(m, note, c.set))).toBeGreaterThan(1);
  });
});
