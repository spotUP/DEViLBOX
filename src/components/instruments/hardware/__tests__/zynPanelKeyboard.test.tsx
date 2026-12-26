// The ZynAddSubFX panel has the keyboard of the original (ledger ZYN-REAL-INTERFACE, detail round 2). A drawn key that
// plays nothing would be dead decoration: it must sound the instrument through the engine, at the velocity dial's value.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { ZynAddSubFXHardware } from '../ZynAddSubFXHardware';

const engine = vi.hoisted(() => ({
  ensureInstrumentReady: vi.fn(async () => undefined),
  triggerNoteAttack: vi.fn(),
  triggerNoteRelease: vi.fn(),
}));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => engine }));
vi.mock('@stores/useInstrumentStore', () => {
  const state = { instruments: [{ id: 7, synthType: 'ZynAddSubFX' }] };
  return { useInstrumentStore: Object.assign((pick: (s: typeof state) => unknown) => pick(state), { getState: () => state }) };
});
afterEach(cleanup);

describe('ZynAddSubFX panel keyboard', () => {
  it('plays a key through the engine at the velocity dial and lets it go; the octave dial moves the keys', async () => {
    const { getByLabelText, getByRole, queryByLabelText } = render(<ZynAddSubFXHardware parameters={{}} onParamChange={() => {}} instrumentId={7} />);
    fireEvent.keyDown(getByRole('slider', { name: 'Keyboard Velocity' }), { key: 'End' });
    const key = getByLabelText('Key C3');
    await act(async () => { fireEvent.pointerDown(key); });
    expect(engine.triggerNoteAttack).toHaveBeenCalledWith(7, 'C3', expect.any(Number), 1, expect.objectContaining({ id: 7 }));
    expect(key.getAttribute('aria-pressed')).toBe('true');
    fireEvent.pointerUp(key);
    expect(engine.triggerNoteRelease).toHaveBeenCalledWith(7, 'C3', expect.any(Number), expect.objectContaining({ id: 7 }));
    expect(getByLabelText('Key C3').getAttribute('aria-pressed')).toBe('false');

    expect(queryByLabelText('Key C9')).toBeNull();
    fireEvent.keyDown(getByRole('slider', { name: 'Keyboard Octave' }), { key: 'End' });
    expect(getByLabelText('Key C9')).toBeTruthy();
  });
});
