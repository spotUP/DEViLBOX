// ES5503-REAL-PANEL (owner 2026-12-26 on the bare ES5503 chip: "this one should probably have a realistic hw ui?").
// The chip gets the drawn panel of the Ensoniq Mirage. It must carry every parameter of the engine that plays it
// (ES5503Synth.setParam), each over its whole range, and its drawn keys must be there to play.
// Inventory: thoughts/shared/research/mirage-parameter-audit-2026-12-27.md.
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { HardwareUIWrapper, hasHardwareUI, hardwareUIIsDefault } from '../HardwareUIWrapper';
import { MAME_GENERIC_TYPES } from '../MAMEGenericHardware';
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
      synthType="MAMEES5503" parameters={{}} instrumentId={1}
      onParamChange={(key, value) => { touched.add(key); synth.setParam(key, value); }}
    />,
  );
  return { ...view, sent, touched, last: () => sent[sent.length - 1] };
}

// [row of the printed list, key, ES5503Param id of ES5503Synth.ts, least, most as the chip gets it]
const ROWS: Array<[label: string, key: string, paramId: number, min: number, max: number]> = [
  ['Waveform', 'waveform', 0, 0, 7], ['Wave Size', 'wave_size', 1, 0, 7], ['Resolution', 'resolution', 2, 0, 7],
  ['Oscillator Mode', 'osc_mode', 3, 0, 3], ['Volume', 'volume', 4, 0, 255], ['Oscillators', 'num_oscillators', 5, 1, 32],
  ['Attack', 'attack_time', 6, 0.001, 5], ['Release', 'release_time', 7, 0.001, 5],
];

describe('Mirage panel of the ES5503 chip', () => {
  it('is the default view, one drawn front panel, and the chip left the shared chip panel', () => {
    expect(hasHardwareUI('MAMEES5503')).toBe(true);
    expect(hardwareUIIsDefault('MAMEES5503')).toBe(true);
    expect(MAME_GENERIC_TYPES).not.toContain('MAMEES5503');
    const { container } = panel();
    expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
    expect(container.querySelector('svg[aria-label="Mirage front panel"] [fill="url(#rp-glass)"]')).toBeTruthy();
    expect(container.querySelector('filter, [filter]')).toBeNull();
  });

  it.each(ROWS)('the %s row sends its whole range to the chip', (label, _key, paramId, min, max) => {
    const { getByRole, last } = panel();
    const row = getByRole('slider', { name: label });
    fireEvent.keyDown(row, { key: 'End' });
    expect(last().paramId).toBe(paramId);
    expect(last().value).toBeCloseTo(max, 6);
    fireEvent.keyDown(row, { key: 'Home' });
    expect(last().paramId).toBe(paramId);
    expect(last().value).toBeCloseTo(min, 6);
  });

  it('works like the machine: a number key picks, Value and the two step keys change', () => {
    const { getByRole, last, sent } = panel();
    fireEvent.click(getByRole('button', { name: 'Number 6' })); // Oscillators, default 8
    fireEvent.click(getByRole('button', { name: 'On / Up' }));  // Parameter is lit: steps to parameter 7, sends nothing
    expect(sent.length).toBe(0);
    fireEvent.click(getByRole('button', { name: 'Off / Down' }));
    fireEvent.click(getByRole('button', { name: 'Value' }));
    fireEvent.click(getByRole('button', { name: 'On / Up' }));
    expect(last()).toEqual({ type: 'setParameter', paramId: 5, value: 9 });
    fireEvent.click(getByRole('button', { name: 'Off / Down' }));
    expect(last()).toEqual({ type: 'setParameter', paramId: 5, value: 7 }); // the test parameters stay empty: one below the default
  });

  it('shows every parameter of the engine, each with a MIDI route, and the 61 keys of the Mirage', () => {
    const { getByRole, getAllByRole, touched } = panel();
    for (const [label] of ROWS) fireEvent.keyDown(getByRole('slider', { name: label }), { key: 'End' });
    const keys = CHIP_SYNTH_DEFS.MAMEES5503.parameters.map((p) => p.key).sort();
    expect(keys.length).toBe(8);
    expect([...touched].sort()).toEqual(keys);
    expect(getAllByRole('slider').length).toBe(8);
    expect(getAllByRole('button', { name: /^Key / }).length).toBe(61);
    expect(getAllByRole('button').length).toBe(61 + 8 + 4); // keys, number keys, Parameter, Value, the two step keys
    const instrument = { id: 1, name: 'Test', synthType: 'MAMEES5503', parameters: {} } as unknown as InstrumentConfig;
    for (const key of keys) {
      expect(hasRoute(`mamees5503.${key}`), key).toBe(true);
      expect(storedPathOfLane(`mamees5503.${key}`, instrument), key).toBe(`parameters.${key}`);
    }
  });
});
