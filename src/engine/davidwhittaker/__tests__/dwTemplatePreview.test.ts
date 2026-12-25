/**
 * A standalone David Whittaker instrument (no song) plays from the template module through the real
 * replayer WASM and worklet, with the instrument's own volume, tuning, vibrato and step sequences.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { startWorklet } from '@/engine/__tests__/workletHarness';
import { chainedHeapTransform, fundamentalHz, renderTicks, rmsPerTick, totalRms } from '@/engine/__tests__/keyboardPreviewHarness';
import { DEFAULT_DAVID_WHITTAKER } from '@/types/instrument/defaults';
import type { DavidWhittakerConfig } from '@/types/instrument';
import { dwOwnVoice, dwPeriodForKey } from '../dwKeyNote';

interface DwModule {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number; _free(p: number): void;
  _dw_create(p: number, n: number, rate: number): number;
  _dw_preview_scan(h: number): void;
  _dw_preview_stop(h: number): void;
  _dw_preview_key(h: number, sample: number, period: number, env: number, arp: number): number;
  _dw_render_multi(h: number, c0: number, c1: number, c2: number, c3: number, frames: number): number;
}

const root = resolve(__dirname, '../../../..');

async function loadWasm(): Promise<DwModule> {
  const dir = resolve(root, 'public/davidwhittaker');
  const factory = new Function('require', '__dirname', `${readFileSync(resolve(dir, 'DavidWhittaker.js'), 'utf8')}; return createDavidWhittaker;`)(createRequire(import.meta.url), dir) as
    (arg: { wasmBinary: Uint8Array }) => Promise<DwModule>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'DavidWhittaker.wasm')) });
}

function keyRms(m: DwModule, h: number): number {
  m._dw_preview_key(h, 0, dwPeriodForKey(60), -1, -1);
  const frames = 8192;
  const buf = m._malloc(frames * 4);
  m._dw_render_multi(h, buf, 0, 0, 0, frames);
  const out = m.HEAPF32.subarray(buf >> 2, (buf >> 2) + frames);
  let sum = 0;
  for (const s of out) sum += s * s;
  m._free(buf);
  m._dw_preview_stop(h);
  return Math.sqrt(sum / frames);
}

describe('David Whittaker standalone template', () => {
  it('a key plays sample 0 of the template', async () => {
    const m = await loadWasm();
    // same file DavidWhittakerSynth fetches as TEMPLATE_URL
    const bytes = readFileSync(resolve(root, 'public/data/songs/david-whittaker/apb.dw'));
    const p = m._malloc(bytes.length);
    m.HEAPU8.set(bytes, p);
    const h = m._dw_create(p, bytes.length, 48000);
    m._free(p);
    expect(h).not.toBe(0);
    m._dw_preview_scan(h);
    m._dw_preview_stop(h);
    expect(keyRms(m, h)).toBeGreaterThan(0.01);
  });
});

describe('a David Whittaker instrument of no song plays its own values', () => {
  const TICKS = 20;
  const bytes = readFileSync(resolve(root, 'public/data/songs/david-whittaker/apb.dw'));

  /** One key of an instrument with `edit` on top of the default record, through the real worklet. */
  async function key(edit: Partial<DavidWhittakerConfig>): Promise<Float32Array> {
    const w = await startWorklet('davidwhittaker', 'DavidWhittaker', chainedHeapTransform);
    await w.send({ type: 'previewLoad', buffer: new Uint8Array(bytes).buffer });
    await w.send({ type: 'noteOn', sample: 0, period: dwPeriodForKey(60), own: dwOwnVoice({ ...DEFAULT_DAVID_WHITTAKER, ...edit }) });
    return renderTicks(w.proc, TICKS, 0);
  }
  const levels = (x: Float32Array) => rmsPerTick(x, TICKS);
  /** Largest difference of two renders, relative to the level of the first. */
  function change(a: Float32Array, b: Float32Array): number {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
    return Math.sqrt(sum / a.length) / totalRms(levels(a));
  }

  it('volume scales the key', async () => {
    const full = totalRms(levels(await key({})));
    expect(full).toBeGreaterThan(0.01);
    expect(totalRms(levels(await key({ defaultVolume: 32 }))) / full).toBeCloseTo(0.5, 1);
    expect(totalRms(levels(await key({ defaultVolume: 0 })))).toBe(0);
  });

  it('a volume sequence is heard step by step and its last step is held', async () => {
    const flat = levels(await key({})), steps = levels(await key({ volseq: [64, 64, 64, 64, 0] }));
    expect(steps[1]).toBeCloseTo(flat[1], 3);
    expect(totalRms(steps.slice(8))).toBeLessThan(0.001);
    expect(totalRms(flat.slice(8, 12))).toBeGreaterThan(0.01);
  });

  it('tuning, vibrato and a frequency sequence change the pitch', async () => {
    const plain = await key({});
    for (const edit of [{ relative: 714 }, { vibratoSpeed: 4, vibratoDepth: 16 }, { vibratoSpeed: 3, vibratoDepth: 10 }, { frqseq: [0, 12] }, { frqseq: [-12, -128, 0] }]) {
      expect(change(plain, await key(edit)), JSON.stringify(edit)).toBeGreaterThan(0.1);
    }
  });

  it('an octave down is the same pitch as twice the tuning value', async () => {
    const hz = (x: Float32Array) => fundamentalHz(x.subarray(2 * 960));
    expect(hz(await key({ frqseq: [-12] })) / hz(await key({ relative: 714 }))).toBeCloseTo(1, 1);
  });

  it('the rate older instruments stored for "not set" keeps the tuning of the sample', async () => {
    expect(change(await key({}), await key({ relative: 8364 }))).toBe(0);
  });
});
