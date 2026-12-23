/** Switching an effect of an instrument the song's engine plays must rebuild the song's effect slots; a synth's chain is ToneEngine's own. */
import { describe, it, expect, vi } from 'vitest';

const schedule = vi.hoisted(() => vi.fn());
vi.mock('@stores/storeAccess', async (orig) => ({ ...(await orig<object>()), scheduleWasmEffectRebuild: schedule }));

import { useInstrumentStore } from '@stores/useInstrumentStore'; // first: from ToneEngine the import cycle leaves the store undefined
import { ToneEngine } from '../ToneEngine';

describe('an effect switched on an instrument', () => {
  it.each([['Sampler', 1], ['TFMXSynth', 1], ['TB303', 0]])('%s: %i slot rebuild', async (synthType, times) => {
    schedule.mockClear();
    useInstrumentStore.setState({ instruments: [{ id: 9, name: 'x', synthType, effects: [] }] as never });
    const self = { _instrFxCtx: { instruments: new Map(), instrumentEffectChains: new Map(), getInstrumentKey: () => 0 } };
    await ToneEngine.prototype.rebuildInstrumentEffects.call(self as never, 9, []);
    expect(schedule).toHaveBeenCalledTimes(times);
  });
});
