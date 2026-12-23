import { expect, it, vi } from 'vitest';
import { startModulation, type ModulationHost } from '../modulationRuntime';

it('a store made anew takes the place of the old one, which is no longer listened to', () => {
  const makeHost = (unsubscribe: () => void): ModulationHost => ({
    store: { getState: () => ({ instruments: [] }), subscribe: vi.fn(() => unsubscribe) },
    engine: () => ({ instancesOf: () => [], getInstrumentSynthType: () => undefined }),
    send: () => {},
    knobOf: () => null,
  });
  const [leftOld, leftNew] = [vi.fn(), vi.fn()];
  startModulation(makeHost(leftOld));
  expect(leftOld).not.toHaveBeenCalled();
  startModulation(makeHost(leftNew));
  expect(leftOld).toHaveBeenCalledTimes(1);
  expect(leftNew).not.toHaveBeenCalled();
});
