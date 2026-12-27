// The Melodica had only a knob page (owner 2026-12-26: "draw all of them"). Its drawn front carries every parameter
// of the engine (thoughts/shared/research/melodica-parameter-audit-2026-12-27.md): each is a knob on the panel, a turn
// lands in instrument.parameters under the engine's own name (MELODICA_PARAMETER_ORDER, index = parameter number),
// over the engine's range, and it has a MIDI route.
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { HardwareUIWrapper, hasHardwareUI } from '../HardwareUIWrapper';
import { MELODICA_GROUPS } from '../MelodicaHardware';
import { MELODICA_PARAMETER_ORDER } from '@engine/vstbridge/reedAndOrganParams';
import { storedPathOfLane } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@typedefs/instrument';

afterEach(cleanup);

const CONTROLS = MELODICA_GROUPS.flatMap((g) => g.controls);
/** PARAM_DEFAULTS of juce-wasm/melodica/MelodicaSynth.cpp, in MELODICA_PARAMETER_ORDER (as controls/MelodicaControls.tsx). */
const ENGINE_START = [0.7, 0.5, 4.5, 0.2, 5.0, 0.15, 0.1, 0.15, 0.2, 0.8];

function panel() {
  let parameters: Record<string, number> = {};
  const view = render(<HardwareUIWrapper synthType="Melodica" parameters={{}} instrumentId={1} onParamChange={(key, value) => { parameters = { ...parameters, [key]: value }; }} />);
  return { ...view, stored: () => parameters };
}

describe('Melodica drawn panel', () => {
  it('is one drawn front with its mouthpiece and 37 keys, static paint only', () => {
    const { container, getAllByRole } = panel();
    expect(hasHardwareUI('Melodica')).toBe(true);
    expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
    expect(container.querySelector('svg[aria-label="Melodica front panel"] [data-mouthpiece]')).toBeTruthy();
    expect(getAllByRole('button', { name: /^Key / }).length).toBe(37);
    expect(container.querySelector('filter, [filter]')).toBeNull();
  });

  it('holds every engine parameter, once, with the engine start value: 10 of 10', () => {
    expect(CONTROLS.map((c) => c.key).sort()).toEqual([...MELODICA_PARAMETER_ORDER].sort());
    expect(MELODICA_PARAMETER_ORDER.map((key) => CONTROLS.find((c) => c.key === key)!.default)).toEqual(ENGINE_START);
    expect(panel().getAllByRole('slider').length).toBe(10);
  });

  it.each(CONTROLS.flatMap((c) => (c.kind === 'knob' ? [[c.key, c] as const] : [])))('%s: the knob stores its value over the engine range', (key, c) => {
    const { getByRole, stored } = panel();
    const slider = getByRole('slider', { name: c.name });
    fireEvent.keyDown(slider, { key: 'End' });
    expect(stored()[key]).toBeCloseTo(c.max, 6);
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(stored()[key]).toBeCloseTo(c.min, 6);
    expect([c.min, c.max]).toEqual(key === 'vibratoRate' ? [0, 10] : key === 'detune' ? [-50, 50] : [0, 1]);
  });

  it.each(CONTROLS.map((c) => c.key))('%s: has a MIDI route to the stored value', (key) => {
    const instrument = { id: 1, name: 'Test', synthType: 'Melodica', parameters: {} } as unknown as InstrumentConfig;
    expect(storedPathOfLane(`melodica.${key}`, instrument)).toBe(`parameters.${key}`);
  });
});
