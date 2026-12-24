// The Roland D-50 opened on the plain knob panel while its drawn front panel was connected to nothing (ledger
// D50-PANEL-DELETE). The editor must open on the drawn panel, and each of its nine controls must write the value
// the plain panel writes, over the same range. What each of them does to the sound: d50Synth.test.ts.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { UnifiedInstrumentEditor } from '../../editors/UnifiedInstrumentEditor';
import { D50Hardware } from '../D50Hardware';
import { D50_LAYOUT } from '@/constants/synthLayouts/d50';
import { D50Synth } from '@engine/d50/D50Synth';
import { hasRoute } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@/types/instrument';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
class FakeResizeObserver { observe() {} unobserve() {} disconnect() {} }
beforeEach(() => { vi.stubGlobal('ResizeObserver', FakeResizeObserver); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const PLAIN = (D50_LAYOUT.tabs ?? []).flatMap((t) => t.sections).flatMap((s) => s.controls);
const CONTROLS: Array<[label: string, key: string]> = [
  ['Upper Level', 'upper_level'], ['Upper Detune', 'upper_detune'], ['Lower Level', 'lower_level'],
  ['Lower Detune', 'lower_detune'], ['Filter Cutoff', 'cutoff'], ['Filter Resonance', 'resonance'],
  ['Chorus', 'chorus'], ['Reverb', 'reverb'], ['Volume', 'volume'],
];

describe('drawn front panel of the Roland D-50', () => {
  it('has every value of the plain panel', () => {
    expect(CONTROLS.map(([, key]) => key).sort()).toEqual(PLAIN.map((c) => c.key).sort());
  });

  it('is what the instrument editor opens on, and each control writes its value', async () => {
    const written: Array<Partial<InstrumentConfig>> = [];
    const instrument = {
      id: 1, name: 'D-50', type: 'synth', synthType: 'D50', effects: [], volume: -6, pan: 0, parameters: { untouched: 5 },
    } as unknown as InstrumentConfig;
    const { container, getByRole } = render(<UnifiedInstrumentEditor instrument={instrument} onChange={(u) => written.push(u)} />);
    await waitFor(() => expect(container.querySelector('svg[aria-label="D-50 front panel"]')).toBeTruthy(), { timeout: 20000 });
    for (const [label, key] of CONTROLS) {
      const control = PLAIN.find((c) => c.key === key) as { min?: number; max?: number };
      const knob = getByRole('slider', { name: label });
      fireEvent.keyDown(knob, { key: 'End' });
      expect(written[written.length - 1].parameters, label).toMatchObject({ untouched: 5, [key]: control.max });
      fireEvent.keyDown(knob, { key: 'Home' });
      expect(written[written.length - 1].parameters, label).toMatchObject({ untouched: 5, [key]: control.min });
    }
  }, 30000);

  it('shows the default of a value the song does not hold, and a stored zero as zero', () => {
    const at = (parameters: Record<string, number>) => {
      const { getByRole } = render(<D50Hardware parameters={parameters} onParamChange={() => undefined} />);
      const shown = CONTROLS.map(([name]) => Number(getByRole('slider', { name }).getAttribute('aria-valuenow')));
      cleanup();
      return shown;
    };
    expect(at({})).toEqual(CONTROLS.map(([, key]) => (PLAIN.find((c) => c.key === key) as { defaultValue?: number }).defaultValue));
    expect(at(Object.fromEntries(CONTROLS.map(([, key]) => [key, 0])))).toEqual(CONTROLS.map(() => 0));
  });

  it('Volume reaches the output of the synth and has a MIDI route', () => {
    const setValueAtTime = vi.fn();
    const synth = Object.assign(Object.create(D50Synth.prototype) as object, {
      panelVolume: { gain: { setValueAtTime }, context: { currentTime: 0 } },
    }) as unknown as D50Synth;
    const { getByRole } = render(<D50Hardware parameters={{}} onParamChange={(key, value) => synth.setParam(key, value)} />);
    fireEvent.keyDown(getByRole('slider', { name: 'Volume' }), { key: 'End' });
    expect(setValueAtTime).toHaveBeenCalledWith(1, 0);
    expect(hasRoute('d50.volume')).toBe(true);
  });
});
