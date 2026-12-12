/**
 * Measures the shipped EQ8Band WASM (public/eq8) with steady sine tones:
 * every band moves the level at its own frequency, the HP/LP corners sit at
 * -3 dB, and EQ8_FREQ_RANGES (the editor / automation / preset ranges) equals
 * the DSP's clamps, so no knob travel is a dead zone.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { EQ8_FREQ_RANGES } from '@/constants/eqPresets';

type Eq8Module = Record<string, (...a: number[]) => number>;
const SR = 48000;
const N = 128;
const DEFAULTS: Record<string, number> = {
  hpFreq: 20, lpFreq: 20000, lowShelfFreq: 100, lowShelfGain: 0,
  peak1Freq: 250, peak1Gain: 0, peak1Q: 1, peak2Freq: 1000, peak2Gain: 0, peak2Q: 1,
  peak3Freq: 3500, peak3Gain: 0, peak3Q: 1, peak4Freq: 8000, peak4Gain: 0, peak4Q: 1,
  highShelfFreq: 8000, highShelfGain: 0, mix: 1,
};

let M: Eq8Module;
let mem: WebAssembly.Memory;
let ptr: { inL: number; inR: number; outL: number; outR: number };

beforeAll(async () => {
  const dir = resolve(__dirname, '../../../../public/eq8');
  const js = readFileSync(`${dir}/EQ8Band.js`, 'utf8').replace(/if\s*\(typeof exports\s*===\s*"object".*$/s, '');
  const create = new Function(`${js}; return createEQ8Band;`)() as (o: { wasmBinary: Uint8Array }) => Promise<Eq8Module>;
  const orig = WebAssembly.instantiate;
  // The module does not export its heap; catch the memory the way EQ8Band.worklet.js does.
  WebAssembly.instantiate = (async (...args: Parameters<typeof orig>) => {
    const r = await orig(...args) as unknown as { instance?: WebAssembly.Instance } & WebAssembly.Instance;
    for (const v of Object.values((r.instance ?? r).exports)) if (v instanceof WebAssembly.Memory) mem = v;
    return r;
  }) as typeof orig;
  try { M = await create({ wasmBinary: readFileSync(`${dir}/EQ8Band.wasm`) }); } finally { WebAssembly.instantiate = orig; }
  ptr = { inL: M._malloc(N * 4), inR: M._malloc(N * 4), outL: M._malloc(N * 4), outR: M._malloc(N * 4) };
});

/** Steady-state gain in dB of a sine at `freq` through one EQ8 instance (all params sent, as EQ8BandEffect does). */
function gainDb(params: Record<string, number>, freq: number): number {
  const h = M._eq8_create(SR);
  for (const [k, v] of Object.entries({ ...DEFAULTS, ...params })) M[`_eq8_set_${k}`](h, v);
  let si = 0, so = 0;
  for (let off = 0; off < SR / 2; off += N) {
    const inL = new Float32Array(mem.buffer, ptr.inL, N);
    const inR = new Float32Array(mem.buffer, ptr.inR, N);
    for (let i = 0; i < N; i++) inL[i] = inR[i] = 0.25 * Math.sin((2 * Math.PI * freq * (off + i)) / SR);
    M._eq8_process(h, ptr.inL, ptr.inR, ptr.outL, ptr.outR, N);
    const out = new Float32Array(mem.buffer, ptr.outL, N);
    if (off >= SR / 4) for (let i = 0; i < N; i++) { si += inL[i] ** 2; so += out[i] ** 2; }
  }
  M._eq8_destroy(h);
  return 10 * Math.log10(so / si);
}

describe('EQ8Band WASM response', () => {
  it('is flat at defaults', () => {
    for (const f of [100, 1000, 8000]) expect(Math.abs(gainDb({}, f))).toBeLessThan(0.2);
  });

  it.each([1, 2, 3, 4])('peak %i moves +/-12 dB at its centre and stays near 0 two octaves away', (b) => {
    const f = DEFAULTS[`peak${b}Freq`];
    for (const g of [12, -12]) {
      expect(gainDb({ [`peak${b}Gain`]: g }, f)).toBeCloseTo(g, 0);
      expect(Math.abs(gainDb({ [`peak${b}Gain`]: g }, f / 4))).toBeLessThan(1.5);
    }
  });

  it('shelves reach most of their gain past the corner and half at it', () => {
    expect(gainDb({ lowShelfGain: 12 }, 30)).toBeGreaterThan(9);
    expect(gainDb({ lowShelfGain: -12 }, 100)).toBeCloseTo(-6, 0);
    expect(Math.abs(gainDb({ lowShelfGain: 12 }, 1000))).toBeLessThan(0.5);
    expect(gainDb({ highShelfGain: 12 }, 16000)).toBeGreaterThan(9);
    expect(gainDb({ highShelfGain: -12 }, 8000)).toBeCloseTo(-6, 0);
    expect(Math.abs(gainDb({ highShelfGain: 12 }, 1000))).toBeLessThan(0.5);
  });

  it('HP and LP are -3 dB at the corner, -12 dB an octave out', () => {
    expect(gainDb({ hpFreq: 500 }, 500)).toBeCloseTo(-3, 0);
    expect(gainDb({ hpFreq: 500 }, 250)).toBeCloseTo(-12, 0);
    expect(gainDb({ lpFreq: 2000 }, 2000)).toBeCloseTo(-3, 0);
    expect(gainDb({ lpFreq: 2000 }, 4000)).toBeLessThan(-11);
  });

  it('EQ8_FREQ_RANGES ends are live and match the DSP clamps', () => {
    for (const b of [1, 2, 3, 4] as const) {
      const [lo, hi] = EQ8_FREQ_RANGES[`peak${b}Freq`];
      // > 11: float32 biquad coefficients lose ~0.7 dB at 18 kHz (peak 4 top end).
      for (const edge of [lo, hi]) expect(gainDb({ [`peak${b}Freq`]: edge, [`peak${b}Gain`]: 12 }, edge)).toBeGreaterThan(11);
      // Past the range the DSP clamps: the bell stays at the range end.
      expect(gainDb({ [`peak${b}Freq`]: hi * 1.5, [`peak${b}Gain`]: 12 }, hi)).toBeGreaterThan(11);
      expect(gainDb({ [`peak${b}Freq`]: lo / 1.5, [`peak${b}Gain`]: 12 }, lo)).toBeGreaterThan(11);
    }
    const [hpLo, hpHi] = EQ8_FREQ_RANGES.hpFreq;
    expect(gainDb({ hpFreq: hpHi * 2 }, hpHi)).toBeCloseTo(-3, 0);
    expect(gainDb({ hpFreq: hpLo }, hpLo)).toBeCloseTo(-3, 0);
    const [lpLo] = EQ8_FREQ_RANGES.lpFreq;
    expect(gainDb({ lpFreq: lpLo / 2 }, lpLo)).toBeCloseTo(-3, 0);
    const [lsLo, lsHi] = EQ8_FREQ_RANGES.lowShelfFreq;
    expect(gainDb({ lowShelfFreq: lsHi * 2, lowShelfGain: 12 }, lsHi)).toBeCloseTo(6, 0);
    expect(lsLo).toBe(20);
    const [hsLo] = EQ8_FREQ_RANGES.highShelfFreq;
    expect(gainDb({ highShelfFreq: hsLo / 2, highShelfGain: 12 }, hsLo)).toBeCloseTo(6, 0);
  });

  it('mix 0 is dry', () => {
    expect(Math.abs(gainDb({ peak2Gain: 12, mix: 0 }, 1000))).toBeLessThan(0.05);
  });
});
