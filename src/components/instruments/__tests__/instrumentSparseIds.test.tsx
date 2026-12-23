/** SunVox instruments carry their module's number, so the ids have gaps. Stepping by one id stopped at the first gap. */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, renderHook, cleanup, fireEvent } from '@testing-library/react';

const { engine, midi } = vi.hoisted(() => ({
  engine: { ensureInstrumentReady: vi.fn(async () => {}), getInstrument: vi.fn(() => ({})), triggerNoteAttack: vi.fn(), triggerNoteRelease: vi.fn() },
  midi: { change: (_id: number, _path: string, _value: number): void => {} },
}));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => engine }));
vi.mock('@/midi/CCMapManager', () => ({
  getCCMapManager: () => ({ onParameterChange: (cb: typeof midi.change) => { midi.change = cb; return () => {}; } }),
}));
vi.mock('tone', async (original) => ({
  ...(await original<typeof import('tone')>()), start: async () => {}, now: () => 0, getContext: () => ({ state: 'running' }),
}));

import { InstrumentList } from '../InstrumentList';
import { useMIDIActions } from '@/hooks/useMIDIActions';
import { nextInstrument, prevInstrument } from '@/engine/keyboard/commands/instrument';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';

const IDS = [2, 5, 19];
const current = () => useInstrumentStore.getState().currentInstrumentId;

beforeEach(() => {
  engine.triggerNoteAttack.mockClear();
  useInstrumentStore.setState({
    instruments: IDS.map((id) => ({ id, name: `module ${id}`, type: 'synth', synthType: 'Synth' })) as unknown as InstrumentConfig[],
    currentInstrumentId: 2,
  });
});
afterEach(cleanup);

describe('instruments whose ids have gaps', () => {
  it('step up and down from a MIDI controller, and stop at both ends', () => {
    renderHook(() => useMIDIActions());
    const step = (path: string) => { midi.change(0, path, 127); return current(); };
    expect([1, 2, 3].map(() => step('edit.instrumentUp'))).toEqual([5, 19, 19]);
    expect([1, 2, 3].map(() => step('edit.instrumentDown'))).toEqual([5, 2, 2]);
  });

  it('step up and down from the keyboard', () => {
    nextInstrument();
    expect(current()).toBe(5);
    nextInstrument();
    expect(current()).toBe(19);
    prevInstrument();
    expect(current()).toBe(5);
  });

  it.each(['ft2', 'default'] as const)('select and preview the clicked row (%s)', async (variant) => {
    const { container } = render(<InstrumentList variant={variant} showPreviewOnClick />);
    const row = container.querySelector('[data-instrument-id="19"]')!;
    fireEvent.click(row);
    expect(current()).toBe(19);
    fireEvent.pointerDown(row);
    await vi.waitFor(() => expect(engine.triggerNoteAttack).toHaveBeenCalled(), { timeout: 2000 });
    const call = engine.triggerNoteAttack.mock.calls[0] as unknown[];
    expect(call[0]).toBe(19);
    expect((call[4] as InstrumentConfig).id).toBe(19);
  });
});
