/** The two plots of the Casio FZ PCM chip follow their controls, on the drawn panel and in the knob editor. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import type { CurveSeries } from '@/types/synthPanel';
import { FZPCM_ENVELOPE_CURVE, FZPCM_WAVE_CURVE, fzWave } from '../fzpcmCurves';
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

const DEFAULTS = Object.fromEntries(CHIP_SYNTH_DEFS.MAMEFZPCM.parameters.map((p) => [p.key, p.default]));
const reader = (over: Record<string, number> = {}) => (key: string) => ({ ...DEFAULTS, ...over })[key] ?? 0;

describe('a plot', () => {
  it.each([['attack', 0.05], ['release', 0.04], ['wave', 4]])('moves with %s', (key, value) => {
    const at = (over: Record<string, number>) => JSON.stringify([FZPCM_ENVELOPE_CURVE, FZPCM_WAVE_CURVE].map((c) => c.series(reader(over))));
    expect(at({ [key]: value })).not.toBe(at({}));
  });

  it('has a shape of its own for each wave', () => {
    const shapes = Array.from({ length: 11 }, (_, i) => JSON.stringify(fzWave(i + 1)));
    expect(new Set(shapes).size).toBe(11);
  });

  it.each(['panel', 'editor'])('is on the %s and shows the stored value', (place) => {
    const show = (parameters: Record<string, number>) => {
      cleanup();
      drawn.length = 0;
      render(place === 'panel'
        ? <HardwareUIWrapper synthType="MAMEFZPCM" parameters={parameters} instrumentId={1} onParamChange={() => undefined} />
        : <ChipSynthControls synthType="MAMEFZPCM" parameters={parameters} instrumentId={1} onParamChange={() => undefined} onLoadPreset={() => undefined} />);
      return drawn.slice(-2);
    };
    const plain = show({});
    expect(plain.map((d) => d.label)).toEqual(['Envelope', 'Wave']);
    const changed = show({ attack: 0.07, wave: 3 });
    for (const i of [0, 1]) expect(JSON.stringify(changed[i])).not.toBe(JSON.stringify(plain[i]));
  });
});
