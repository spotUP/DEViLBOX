import { describe, it, expect } from 'vitest';
import { ladderDb, envCutoff, dirtyShape, oscSample, dynCutoff, dfdAcidPlots } from '../dfdAcidCurves';
import { DEFAULT_DFD_ACID, DFD_ACID_LIVE_PARAMS } from '@/engine/dfd-acid/dfdAcidParams';
import { DFD_ACID_SECTIONS } from '../../controls/dfdAcidSections';

describe('dfdAcidCurves laws (dfd_acid.h)', () => {
  it('ladder: flat passband with makeup, 24 dB/octave, resonance peak at cutoff', () => {
    expect(ladderDb(10, 1000, 0)).toBeCloseTo(0, 1);
    expect(ladderDb(8000, 1000, 0) - ladderDb(16000, 1000, 0)).toBeCloseTo(24, 0);
    expect(ladderDb(1000, 1000, 0.9)).toBeGreaterThan(ladderDb(100, 1000, 0.9));
  });
  it('filter envelope starts at cutoff * 2^(envmod * 5.5) and decays to cutoff', () => {
    expect(envCutoff(0, 500, 0.4, 0.3)).toBeCloseTo(500 * 2 ** 2.2, 3);
    expect(envCutoff(10, 500, 0.4, 0.3)).toBeCloseTo(500, 1);
  });
  it('shapers: zero drive is identity, Drive2 passes through zero, fold bends', () => {
    expect(dirtyShape(0.5, 0, 0)).toBeCloseTo(Math.tanh(0.5), 6);
    expect(dirtyShape(0, 1, 0.5)).toBeCloseTo(0, 6);
    expect(dirtyShape(1, 0.5, 1)).not.toBeCloseTo(dirtyShape(1, 0.5, 0), 2);
  });
  it('oscillator mixes saw and pulse; dynamic filter spans 200 * 2^1.5 at depth 0', () => {
    expect(oscSample(0.25, 0, 0.5, 0)).toBeCloseTo(-0.5, 6);
    expect(oscSample(0.25, 1, 0.5, 0)).toBe(1);
    expect(dynCutoff(0.3, 0)).toBeCloseTo(200 * 2 ** 1.5, 6);
    expect(dynCutoff(1, 1)).toBeCloseTo(200 * 2 ** 6.5, 6);
  });
});

describe('dfdAcid panel reachability', () => {
  it('every live parameter sits in exactly one section', () => {
    const all = DFD_ACID_SECTIONS.flatMap((s) => s.keys);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual(DFD_ACID_LIVE_PARAMS.map((p) => p.id).sort());
  });
  it('each section has a plot whose stroke moves with its knob', () => {
    const turn: Record<string, string> = { sound: 'cutoff', voice: 'wave', dirty: 'fold', fx: 'dyn_depth' };
    const base = dfdAcidPlots((k) => DEFAULT_DFD_ACID[k] ?? 0, ['#0ff', '#f0f']);
    for (const s of DFD_ACID_SECTIONS) {
      const key = turn[s.group];
      const moved = dfdAcidPlots((k) => (k === key ? (DEFAULT_DFD_ACID[k] ?? 0) * 0.5 + 0.3 : DEFAULT_DFD_ACID[k] ?? 0), ['#0ff', '#f0f']);
      expect(base[s.group].length).toBeGreaterThan(0);
      expect(JSON.stringify(moved[s.group][0].series)).not.toBe(JSON.stringify(base[s.group][0].series));
    }
  });
});
