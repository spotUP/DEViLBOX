/** The four plots of the Roland GP follow every control they show, on the drawn panel and in the knob editor. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import type { CurveSeries } from '@/types/synthPanel';
import { ROLAND_GP_CURVES, gpFilterDb, gpFullTime } from '../rolandGpCurveModels';
import { HardwareUIWrapper } from '../../hardware/HardwareUIWrapper';
import { ChipSynthControls } from '../../controls/ChipSynthControls';

const drawn: Array<{ label: string; series: CurveSeries[] }> = [];
vi.mock('../CurveCanvas', () => ({
  CurveCanvas: ({ curve, series }: { curve: { label: string }; series: CurveSeries[] }) => {
    drawn.push({ label: curve.label, series });
    return <div data-plot={curve.label} />;
  },
}));
afterEach(() => { cleanup(); drawn.length = 0; });

const DEFAULTS = Object.fromEntries(CHIP_SYNTH_DEFS.MAMERolandGP.parameters.map((p) => [p.key, p.default]));
const reader = (over: Record<string, number> = {}) => (key: string) => ({ ...DEFAULTS, ...over })[key] ?? 0;

describe('the laws of the chip', () => {
  it('fades over the whole range in 1.02 s at speed 32 and halves that 16 steps up', () => {
    // 522240 sixteenths of a level unit, 32 for each frame at speed 32, 32000 frames a second
    expect(gpFullTime(32)).toBeCloseTo(522240 / 32 / 32000, 9);
    expect(gpFullTime(48)).toBeCloseTo(gpFullTime(32) / 2, 9);
  });
  it('passes low frequencies whole and falls 12 dB in each octave above the cutoff', () => {
    expect(gpFilterDb(20, 0.1, 1.4, false)).toBeCloseTo(0, 1);
    expect(gpFilterDb(2000, 0.1, 1.4, false) - gpFilterDb(4000, 0.1, 1.4, false)).toBeGreaterThan(9);
    expect(gpFilterDb(12000, 0.1, 1.4, true)).toBeGreaterThan(-3);
  });
});

describe('a plot', () => {
  const moves: Array<[key: string, value: number, context?: Record<string, number>]> = [
    ['attackSpeed', 40], ['attackCurve', 1], ['decaySpeed', 60, { sustainLevel: 64 }], ['decayCurve', 0, { sustainLevel: 64 }],
    ['sustainLevel', 64], ['releaseSpeed', 20], ['releaseCurve', 0], ['level2', 100], ['level2Speed', 40], ['level2Curve', 1, { level2Speed: 40 }],
    ['filterMode', 1], ['cutoffStart', 20], ['cutoff', 40], ['cutoffSpeed', 20, { cutoff: 40 }], ['cutoffCurve', 0, { cutoff: 40 }], ['resonance', 120],
    ['chorusRate', 3], ['chorusDepth', 300], ['chorusDelay', 900],
  ];
  it.each(moves)('moves with %s', (key, value, context = {}) => {
    const at = (over: Record<string, number>) => JSON.stringify(ROLAND_GP_CURVES.map((c) => [c.xDomain instanceof Function ? c.xDomain(reader(over)) : c.xDomain, c.series(reader(over))]));
    expect(at({ ...context, [key]: value })).not.toBe(at(context));
  });

  it.each(['panel', 'editor'])('is on the %s and shows the stored value', (place) => {
    const show = (parameters: Record<string, number>) => {
      cleanup();
      drawn.length = 0;
      render(place === 'panel'
        ? <HardwareUIWrapper synthType="MAMERolandGP" parameters={parameters} instrumentId={1} onParamChange={() => undefined} />
        : <ChipSynthControls synthType="MAMERolandGP" parameters={parameters} instrumentId={1} onParamChange={() => undefined} onLoadPreset={() => undefined} />);
      return drawn.slice(-4);
    };
    const plain = show({});
    expect(plain.map((d) => d.label)).toEqual(['Volume Envelopes', 'Filter', 'Cutoff Sweep', 'Chorus Delay']);
    const changed = show({ attackSpeed: 40, cutoff: 40, chorusDelay: 900 });
    for (const i of [0, 1, 2, 3]) expect(JSON.stringify(changed[i])).not.toBe(JSON.stringify(plain[i]));
  });
});
