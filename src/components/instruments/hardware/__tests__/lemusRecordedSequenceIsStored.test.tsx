/**
 * Regression LEMUS-SYNTHS-PORT: the sequence recorded on the Pro-One was lost on save, because nothing stored what
 * the live voice hands over through onState. useLemusLive writes it into instrument.lemus.state.
 */
import React from 'react';
import { it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';

const voice = vi.hoisted((): { onState?: (state: number[]) => void; onLamps?: (lamps: number) => void } => ({ onState: undefined, onLamps: undefined }));
vi.mock('@engine/ToneEngine', async (original) => {
  const instruments = new Map<number, unknown>([[(1 << 16) | 0xFFFF, voice]]);
  const engine = new Proxy({ instruments } as Record<string | symbol, unknown>, { get: (target, key) => (key in target ? target[key] : () => undefined) });
  return { ...(await original<Record<string, unknown>>()), getToneEngine: () => engine };
});

import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { LEMUS_MACHINES } from '@engine/lemus/lemusMachines';
import { useLemusLive } from '../lemus/useLemusLive';

const Host: React.FC = () => <span data-lamps={useLemusLive(1)} />;

afterEach(() => { cleanup(); vi.useRealTimers(); });

it('a recorded sequence and the Gate lamp reach the instrument and the panel', () => {
  vi.useFakeTimers();
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'LemusProOne' } as InstrumentConfig] });
  const { container } = render(<Host />);
  act(() => { vi.advanceTimersByTime(1100); });
  expect(voice.onState, 'the live voice is bound').toBeTypeOf('function');
  act(() => { voice.onState?.([3, 1, 4, 1, 5]); voice.onLamps?.(1); });
  const lemus = useInstrumentStore.getState().instruments[0].lemus;
  expect(lemus?.state).toEqual([3, 1, 4, 1, 5]);
  expect(lemus?.params.length).toBe(LEMUS_MACHINES.LemusProOne.params.length);
  expect(container.querySelector('[data-lamps="1"]')).not.toBeNull();
});
