import { describe, it, expect } from 'vitest';
import { SWEEP_TEMPLATES, buildSweepPoints, sweepShape } from '../sweep';
import { masterFxChanges } from '@hooks/useAutomationRecording';
import type { EffectConfig } from '@typedefs/instrument';

describe('sweep templates', () => {
  it('has the eleven templates', () => {
    expect(SWEEP_TEMPLATES).toHaveLength(11);
  });

  it('Rise and Fall run from one end to the other', () => {
    const rise = buildSweepPoints('Rise', 64, 0.2, 0.8, 1);
    expect(rise[0]).toBeCloseTo(0.2);
    expect(rise[63]).toBeCloseTo(0.8);
    for (let i = 1; i < 64; i++) expect(rise[i]).toBeGreaterThanOrEqual(rise[i - 1]);
    const fall = buildSweepPoints('Fall', 64, 0.2, 0.8, 1);
    expect(fall[0]).toBeCloseTo(0.8);
    expect(fall[63]).toBeCloseTo(0.2);
  });

  it('Build And Drop snaps back on the last row', () => {
    const v = buildSweepPoints('Build And Drop', 32, 0, 1, 1);
    expect(v[30]).toBeGreaterThan(0.8);
    expect(v[31]).toBe(0);
  });

  it('Gate and Wobble repeat per cycle; Hold stays at From', () => {
    const gate = buildSweepPoints('Gate', 64, 0, 1, 4);
    expect(gate.filter((x) => x === 1).length).toBe(32);
    expect(sweepShape('Wobble', 0.25, 4)).toBeCloseTo(0);
    expect(sweepShape('Wobble', 0.125, 4)).toBeCloseTo(1);
    expect(new Set(buildSweepPoints('Hold', 16, 0.3, 0.9, 1))).toEqual(new Set([0.3]));
  });

  it('keeps values inside 0..1', () => {
    for (const t of SWEEP_TEMPLATES) {
      for (const x of buildSweepPoints(t, 48, 0, 1, 8)) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1); }
    }
  });
});

describe('master effect recording', () => {
  const fx = (freq: number, wet = 100) => ({ id: 'a', type: 'Filter', wet, parameters: { frequency: freq, Q: 1 } }) as unknown as EffectConfig;
  it('reports changed automatable values as normalized lane points', () => {
    expect(masterFxChanges([fx(20)], [fx(20000, 50)])).toEqual([
      { param: 'masterFx.a.frequency', value: 1 },
      { param: 'masterFx.a.wet', value: 0.5 },
    ]);
    expect(masterFxChanges([fx(100)], [fx(100)])).toEqual([]);
  });
});
