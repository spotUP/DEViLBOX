/**
 * The Tonewheel Organ and Melodica panels sent a moved knob to the running synth only: the song did not keep it, and
 * a panel opened on a loaded song showed the defaults.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { InstrumentConfig } from '@typedefs/instrument';

const synth = { ensureInitialized: async () => {}, setParameter: vi.fn(), getParameter: vi.fn(), getParams: () => [] };
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ getInstrumentKey: () => 1, ensureInstrumentReady: async () => {}, instruments: new Map([[1, synth]]) }),
}));

import { MelodicaControls } from '../MelodicaControls';
import { TonewheelOrganControls } from '../TonewheelOrganControls';

class FakeResizeObserver { observe() {} unobserve() {} disconnect() {} }
beforeEach(() => { vi.stubGlobal('ResizeObserver', FakeResizeObserver); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const instrument = (synthType: string, parameters: Record<string, number>) =>
  ({ id: 1, name: 'x', type: 'synth', synthType, volume: -12, pan: 0, effects: [], parameters }) as unknown as InstrumentConfig;

describe('bridge synth panels', () => {
  it('Tonewheel Organ stores a changed percussion next to the values the song already has', async () => {
    synth.getParameter.mockImplementation((id: number) => (id === 9 ? 2 : 0));
    const onChange = vi.fn();
    const { findByText, getByText } = render(<TonewheelOrganControls instrument={instrument('TonewheelOrgan', { percussion: 2, volume: 0.4 })} onChange={onChange} />);
    expect((await findByText('3RD')).closest('button')!.getAttribute('aria-pressed'), 'the panel shows the stored percussion').toBe('true');
    fireEvent.click(getByText('2ND'));
    expect(onChange).toHaveBeenLastCalledWith({ parameters: { percussion: 1, volume: 0.4 } });
    fireEvent.click(getByText('SOFT'));
    expect(onChange).toHaveBeenLastCalledWith({ parameters: { percussion: 1, percussionSoft: 1, volume: 0.4 } });
  });

  it('Melodica stores a moved knob', async () => {
    synth.getParameter.mockImplementation((id: number) => (id === 0 ? 0.2 : 0));
    const onChange = vi.fn();
    const { findByText, getByRole } = render(<MelodicaControls instrument={instrument('Melodica', { breath: 0.2 })} onChange={onChange} />);
    await findByText('Breath & Dynamics');
    const breath = getByRole('slider', { name: 'Breath' });
    expect(breath.getAttribute('aria-valuenow')).toBe('0.2');
    fireEvent.contextMenu(breath); // reset to the default
    expect(onChange).toHaveBeenLastCalledWith({ parameters: { breath: 0.7 } });
  });
});
