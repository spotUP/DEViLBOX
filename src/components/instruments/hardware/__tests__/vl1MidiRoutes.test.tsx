// VL1-NO-MIDI-ROUTES: the VL-1 had its MIDI routes (standalonePages.ts), but the slides of the drawn front did not name
// them, so no slide could be chosen for a modulator or held against its own automation lane.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { InstrumentConfig } from '@typedefs/instrument';

const applied: Array<Record<string, number>> = [];
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ instruments: new Map(), updateComplexSynthParameters: (_id: number, c: Record<string, number>) => { applied.push(c); } }, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
  }),
}));

import { KnobChooserContext } from '@components/controls/knobChoice';
import { hasRoute, routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { useInstrumentStore } from '@/stores';
import { VFX_PARAM_DEFAULTS } from '@/engine/vfx/VFXSynth';
import { VL1FrontPanel, VL1_SLIDES } from '../VL1FrontPanel';
import { VFXFrontPanel } from '../VFXFrontPanel';

let frames: FrameRequestCallback[] = [];
beforeEach(() => { frames = []; vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** The route names the controls of a panel answer to. */
function namedBy(panel: React.ReactElement): string[] {
  const find = vi.fn(() => null);
  render(<KnobChooserContext.Provider value={{ find, onPage: () => () => {} }}>{panel}</KnobChooserContext.Provider>);
  return [...new Set((find.mock.calls as unknown as string[][]).map(([key]) => key))].sort();
}

describe('MIDI routes of the VL-1 and VFX fronts', () => {
  it.each([
    ['VL-1', <VL1FrontPanel parameters={{}} onParamChange={() => {}} />, VL1_SLIDES.map((s) => `vl1.${s.key}`)],
    ['VFX', <VFXFrontPanel parameters={{}} onParamChange={() => {}} />, Object.keys(VFX_PARAM_DEFAULTS).map((k) => `mamevfx.${k}`)],
  ])('every continuous control of the %s names its route', (_name, panel, routes) => {
    expect(namedBy(panel)).toEqual([...routes].sort());
    expect(routes.filter((r) => !hasRoute(r))).toEqual([]);
  });

  it.each(VL1_SLIDES.map((s) => s.key))('a controller moves vl1.%s in the song and in the engine', (key) => {
    // Tune is a pitch multiplier; its route starts at 0.5 and VL1.worklet.js holds every value to 0..1
    const heard = key === 'tune' ? [0.5, 0.75, 1, 1] : [0, 0.25, 0.5, 1];
    [0, 0.25, 0.5, 1].forEach((turn, i) => {
      applied.length = 0;
      useInstrumentStore.setState({
        instruments: [{ id: 1, name: 'x', type: 'synth', synthType: 'VL1', volume: -12, pan: 0, effects: [], vl1: { [key]: 0.123 } } as unknown as InstrumentConfig],
        currentInstrumentId: 1,
      });
      routeParameterToEngine(`vl1.${key}`, turn, 1);
      const run = frames; frames = []; run.forEach((f) => f(0));
      const sent = applied.at(-1)?.[key];
      expect(Math.min(1, sent!)).toBeCloseTo(heard[i], 9);
      expect((useInstrumentStore.getState().instruments[0].vl1 as Record<string, number>)[key]).toBe(sent);
    });
  });
});
