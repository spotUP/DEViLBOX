import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readFm1DubWasmData } from '@/engine/fm1dub/fm1dubWasm';
import { FM1DUB_SECTIONS } from '@/engine/fm1dub/fm1dubParams';
import {
  FM1DUB_P, fm1dubPlots, kickHzAt, kickNote, kickPitch, lfoSixteenths, noiseLfoAt, stabCutoffAt, stabCutoffHz,
  stabDamping, stabFilterDb,
} from '../fm1dubCurves';

const dir = path.join(process.cwd(), 'public/fm1dub');

describe('fm1dubCurves (amb.c laws)', () => {
  it('follows the stab filter and its envelope', () => {
    expect(stabCutoffHz(0, 0)).toBe(110);
    expect(stabCutoffHz(100, 0)).toBeCloseTo(110 * 2 ** 5.5);
    expect(stabDamping(0)).toBeCloseTo(0.8);
    expect(stabDamping(100)).toBe(0.12);
    expect(stabFilterDb(1000, 1.414, 1000)).toBeCloseTo(-3, 0); // Butterworth-like corner
    expect(stabFilterDb(1000, 0.8, 8000)).toBeLessThan(-30);
    expect(stabFilterDb(1000, 0.8, 20)).toBeLessThan(stabFilterDb(1000, 0.8, 200)); // the high-pass
    expect(stabCutoffAt(500, 2, 0.1, 0)).toBeCloseTo(2000);
    expect(stabCutoffAt(500, 2, 0.1, 1)).toBeCloseTo(500, 0);
  });

  it('times the kick and the noise LFO', () => {
    expect(kickNote(0)).toBe(31); // C: up a fifth
    expect(kickNote(5)).toBe(29); // F and up: the note itself
    const k = kickPitch((i) => (i === FM1DUB_P.ROOT ? 9 : 0)); // A, Tight
    expect(k.endHz).toBeCloseTo(55);
    expect(kickHzAt(k, 0)).toBeCloseTo(55 * 2.75);
    expect(kickHzAt(k, 0.2)).toBeLessThan(56);
    expect(lfoSixteenths(0)).toBe(16);
    expect(lfoSixteenths(-2)).toBe(4);
    expect(lfoSixteenths(1)).toBe(32);
    expect(noiseLfoAt(100, 0, 100, 0, 4)).toBeCloseTo(1);
  });

  it('builds every plot from the engine table defaults, in sections the panel has, and moves with a knob', async () => {
    const d = await readFm1DubWasmData(fs.readFileSync(path.join(dir, 'Fm1Dub.js'), 'utf8'), fs.readFileSync(path.join(dir, 'Fm1Dub.wasm')));
    expect(d.index.root).toBe(FM1DUB_P.ROOT); // the enum indexes agree with the built engine
    const values = d.params.map((p) => p.def);
    const get = (i: number): number => {
      const v = values[i];
      if (v === undefined) throw new Error(`no DUB-1 parameter ${i}`);
      return v;
    };
    const before = fm1dubPlots(get, ['#000001', '#000002']);
    const titles = new Set(FM1DUB_SECTIONS.map(([, , title]) => title));
    for (const title of Object.keys(before)) expect(titles.has(title)).toBe(true);
    const all = Object.values(before).flat();
    expect(all.length).toBe(6);
    for (const plot of all) {
      for (const s of plot.series) {
        expect(s.points.length).toBeGreaterThan(1);
        for (const [x, y] of s.points) expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
      }
    }
    values[FM1DUB_P.CUTOFF] = d.params[FM1DUB_P.CUTOFF].min;
    values[FM1DUB_P.PTONE] = 100;
    const after = fm1dubPlots(get, ['#000001', '#000002']);
    const stab = 'Space, Stab Filter and Arrangement';
    const fm = 'Frequency Modulation Pages';
    expect(after[stab][0].series).not.toEqual(before[stab][0].series);
    expect(after[fm][0].series).not.toEqual(before[fm][0].series);
  });
});
