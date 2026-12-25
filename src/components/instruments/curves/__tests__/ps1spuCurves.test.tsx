/** The two plots of the PlayStation SPU follow every control they show, on the drawn panel and in the knob editor. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import type { CurveSeries } from '@/types/synthPanel';
import { PS1SPU_ENVELOPE_CURVE, PS1SPU_WAVE_CURVE, spuEnvelope } from '../ps1spuCurves';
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

const DEFAULTS = Object.fromEntries(CHIP_SYNTH_DEFS.MAMEPS1SPU.parameters.map((p) => [p.key, p.default]));
const reader = (over: Record<string, number> = {}) => (key: string) => ({ ...DEFAULTS, ...over })[key] ?? 0;

describe('the envelope', () => {
  it('reads the time tables of the chip', () => {
    // spu_tables.cpp: linear attack 20, decay 10, linear release 14
    expect(spuEnvelope(reader())).toMatchObject({ attack: 1.7, release: 1740, sustain: Infinity, sustainLevel: 13 / 16 });
    expect(spuEnvelope(reader()).decay).toBeCloseTo(110 * 3 / 16, 6);
  });

  it('agrees with the tables of the source that is built', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(`${process.cwd()}/wasm/chip-players/mame-wasm/ps1spu/upstream/spu_tables.cpp`, 'utf8');
    const table = (name: string) => [...source.matchAll(new RegExp(`\\b${name}\\[\\d+\\]\\s*=\\s*(ms|s)_to_rate\\(([\\d.]+)`, 'g'))]
      .map((m) => Math.round(parseFloat(m[2]) * (m[1] === 's' ? 1000 : 1) * 100) / 100);
    const attack = table('linear_rate'), release = table('linear_release_rate'), slow = table('exp_release_rate');
    for (let r = 0; r < 100; r++) expect(spuEnvelope(reader({ attackRate: r })).attack, `attack ${r}`).toBe(attack[r]);
    for (let r = 0; r < 27; r++) {
      expect(spuEnvelope(reader({ releaseRate: r })).release, `release ${r}`).toBe(release[r]);
      expect(spuEnvelope(reader({ releaseRate: r, releaseMode: 1 })).release, `slow release ${r}`).toBe(slow[r]);
    }
  });
});

describe('a plot', () => {
  const moves: Array<[key: string, value: number, context?: Record<string, number>]> = [
    ['attackMode', 1], ['attackRate', 60], ['decayRate', 15], ['sustainLevel', 3], ['sustainMode', 1, { sustainRate: 50 }],
    ['sustainDirection', 1, { sustainRate: 50 }], ['sustainRate', 40], ['releaseMode', 1], ['releaseRate', 20],
    ['wave', 0], ['noise', 1], ['noiseClock', 10, { noise: 1 }], ['pitchModulation', 1],
    ['modulatorWave', 3, { pitchModulation: 1 }], ['modulatorPitch', -12, { pitchModulation: 1 }], ['modulatorLevel', 2, { pitchModulation: 1 }],
  ];
  it.each(moves)('moves with %s', (key, value, context = {}) => {
    const curve = [PS1SPU_ENVELOPE_CURVE, PS1SPU_WAVE_CURVE];
    const at = (over: Record<string, number>) => JSON.stringify(curve.map((c) => c.series(reader(over))));
    expect(at({ ...context, [key]: value })).not.toBe(at(context));
  });

  it.each(['panel', 'editor'])('is on the %s and shows the stored value', (place) => {
    const show = (parameters: Record<string, number>) => {
      cleanup();
      drawn.length = 0;
      render(place === 'panel'
        ? <HardwareUIWrapper synthType="MAMEPS1SPU" parameters={parameters} instrumentId={1} onParamChange={() => undefined} />
        : <ChipSynthControls synthType="MAMEPS1SPU" parameters={parameters} instrumentId={1} onParamChange={() => undefined} onLoadPreset={() => undefined} />);
      return drawn.slice(-2);
    };
    const plain = show({});
    expect(plain.map((d) => d.label)).toEqual(['Envelope', 'Wave']);
    const changed = show({ attackRate: 70, wave: 0 });
    for (const i of [0, 1]) expect(JSON.stringify(changed[i])).not.toBe(JSON.stringify(plain[i]));
  });
});
