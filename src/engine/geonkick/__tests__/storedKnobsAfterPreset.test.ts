/** Knobs turned from the knob page are stored next to the preset, and set again after it when the kick is created. */
import { it, expect, vi } from 'vitest';

const posted = vi.hoisted(() => [] as unknown[][]);
vi.mock('../GeonkickEngine', async (original) => ({
  ...(await original<object>()),
  GeonkickEngine: class {
    output = {};
    ready = () => Promise.resolve();
    setLimiter = (v: number) => { posted.push(['limiter', v]); };
    setFilterCutoff = (v: number) => { posted.push(['cutoff', v]); };
    constructor() {
      // The preset sets some fifty other things: accept them all
      return new Proxy(this, { get: (t, key) => Reflect.get(t, key) ?? (() => {}) });
    }
  },
}));

import { GeonkickSynth, knobsAfterPanelEdit } from '../GeonkickSynth';

it('sets the stored knobs after the preset, and without one', async () => {
  new GeonkickSynth({ preset: { kick: { limiter: 1 } }, knobs: { limiter: 0.3 } }, 1);
  await vi.waitFor(() => expect(posted).toHaveLength(2));
  expect(posted).toEqual([['limiter', 1], ['limiter', 0.3]]);
  posted.length = 0;
  new GeonkickSynth({ knobs: { filterCutoff: 0.5 } }, 1);
  await vi.waitFor(() => expect(posted).toEqual([['cutoff', 0.5]]));
});

it('a panel edit of the same setting drops the older turn, and no other', () => {
  expect(knobsAfterPanelEdit({ osc1Freq: 0.2, limiter: 0.3 }, 'osc1.freq_env.amplitude')).toEqual({ limiter: 0.3 });
  expect(knobsAfterPanelEdit({ limiter: 0.3 }, 'osc1.phase')).toEqual({ limiter: 0.3 });
  expect(knobsAfterPanelEdit(undefined, 'kick.limiter')).toBeUndefined();
});
