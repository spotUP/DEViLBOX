// The Ensoniq ESQ-1 (MAMEDOC) had only the MAME register page. Its drawn panel must carry every parameter of the
// engine that plays it (ES5503Synth.setParam), and each one must reach the chip over its whole range.
// Inventory: thoughts/shared/research/esq1-parameter-audit-2026-12-26.md.
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { HardwareUIWrapper, hasHardwareUI, hardwareUIIsDefault } from '../HardwareUIWrapper';
import { ES5503Synth } from '@engine/es5503/ES5503Synth';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { hasRoute, storedPathOfLane } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@typedefs/instrument';

afterEach(cleanup);

type Message = { type: string; paramId: number; value: number };

/** The panel on a real ES5503Synth.setParam, with the worklet port recorded. */
function panel() {
  const sent: Message[] = [];
  const touched = new Set<string>();
  const synth = Object.assign(Object.create(ES5503Synth.prototype) as object, {
    _isReady: true, _disposed: false, workletNode: { port: { postMessage: (m: Message) => { sent.push(m); } } },
  }) as unknown as ES5503Synth;
  const view = render(
    <HardwareUIWrapper
      synthType="MAMEDOC" parameters={{}} instrumentId={1}
      onParamChange={(key, value) => { touched.add(key); synth.setParam(key, value); }}
    />,
  );
  return { ...view, sent, touched, last: () => sent[sent.length - 1] };
}

// [soft button, key, ES5503Param id of ES5503Synth.ts, least, most]
const FIELDS: Array<[label: string, key: string, paramId: number, min: number, max: number]> = [
  ['Waveform', 'waveform', 0, 0, 7], ['Wave Size', 'wave_size', 1, 0, 7], ['Resolution', 'resolution', 2, 0, 7],
  ['Oscillator Mode', 'osc_mode', 3, 0, 3], ['Oscillators', 'num_oscillators', 5, 1, 32],
  ['Attack', 'attack_time', 6, 0.001, 5], ['Release', 'release_time', 7, 0.001, 5],
];

describe('ESQ-1 panel of the Ensoniq DOC synth', () => {
  it('is the default view and one drawn front panel', () => {
    expect(hasHardwareUI('MAMEDOC')).toBe(true);
    expect(hardwareUIIsDefault('MAMEDOC')).toBe(true);
    const { container } = panel();
    expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
    expect(container.querySelector('svg[aria-label="ESQ-1 front panel"]')).toBeTruthy();
    // Drawn with the realistic parts: seven soft keys and two step keys in wells, the display behind glass; no filter.
    expect(container.querySelectorAll('svg[aria-label="ESQ-1 front panel"] [role="button"] [fill="url(#rp-recess)"]').length).toBe(9);
    expect(container.querySelector('svg[aria-label="ESQ-1 front panel"] [fill="url(#rp-glass)"]')).toBeTruthy();
    expect(container.querySelector('filter, [filter]')).toBeNull();
  });

  it('the volume slider sends its full range to the chip register', () => {
    const { getByRole, last } = panel();
    const slider = getByRole('slider', { name: 'Volume' });
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(last()).toEqual({ type: 'setParameter', paramId: 4, value: 0 });
    fireEvent.keyDown(slider, { key: 'End' });
    expect(last()).toEqual({ type: 'setParameter', paramId: 4, value: 255 });
  });

  it.each(FIELDS)('the %s soft button puts the value on the data entry slider, whole range to the chip', (label, _key, paramId, min, max) => {
    const { getByRole, last } = panel();
    fireEvent.click(getByRole('button', { name: label }));
    const slider = getByRole('slider', { name: 'Data Entry' });
    fireEvent.keyDown(slider, { key: 'End' });
    expect(last().paramId).toBe(paramId);
    expect(last().value).toBeCloseTo(max, 6);
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(last().paramId).toBe(paramId);
    expect(last().value).toBeCloseTo(min, 6);
  });

  it('the step buttons move the picked value by one step', () => {
    const { getByRole, last } = panel();
    fireEvent.click(getByRole('button', { name: 'Oscillators' })); // default 8
    fireEvent.click(getByRole('button', { name: 'Increase Value' }));
    expect(last()).toEqual({ type: 'setParameter', paramId: 5, value: 9 });
    fireEvent.click(getByRole('button', { name: 'Decrease Value' }));
    expect(last()).toEqual({ type: 'setParameter', paramId: 5, value: 7 }); // the test parameters stay empty: one below the default
  });

  it('shows every parameter of the engine, each with a MIDI route', () => {
    const { getByRole, getAllByRole, touched } = panel();
    fireEvent.keyDown(getByRole('slider', { name: 'Volume' }), { key: 'End' });
    for (const [label] of FIELDS) {
      fireEvent.click(getByRole('button', { name: label }));
      fireEvent.keyDown(getByRole('slider', { name: 'Data Entry' }), { key: 'End' });
    }
    const keys = CHIP_SYNTH_DEFS.MAMEES5503.parameters.map((p) => p.key).sort();
    expect(keys.length).toBe(8);
    expect([...touched].sort()).toEqual(keys);
    expect(getAllByRole('slider').length).toBe(2);
    expect(getAllByRole('button').length).toBe(FIELDS.length + 2);
    const instrument = { id: 1, name: 'Test', synthType: 'MAMEDOC', parameters: {} } as unknown as InstrumentConfig;
    for (const key of keys) {
      expect(hasRoute(`mamedoc.${key}`), key).toBe(true);
      expect(storedPathOfLane(`mamedoc.${key}`, instrument), key).toBe(`parameters.${key}`);
    }
  });
});
