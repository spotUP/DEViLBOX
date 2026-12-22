/**
 * GF-1: the analysers behind an equaliser curve exist only while the curve is
 * open, on screen and the app sounds; silence paints no spectrum.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';

vi.mock('@utils/audio-context', async (original) => ({
  ...(await original<object>()),
  getNativeAudioNode: (node: unknown) => node,
}));

import { EQCurve, type EQBand } from '../EQCurve';
import { ViewActiveContext } from '@/hooks/useFrameGate';
import { _setSoundingForTest } from '@engine/audio/signalPresence';
import { useAudioStore } from '@stores/useAudioStore';
import { useSettingsStore } from '@stores/useSettingsStore';

const BANDS: EQBand[] = [{ type: 'peaking', freq: 1000, gain: 6, q: 1 }];

let frames: FrameRequestCallback[] = [];
let now = 0;
function run(count = 6): void {
  for (let i = 0; i < count; i++) {
    now += 1000 / 30 + 1;
    const due = frames;
    frames = [];
    act(() => due.forEach((cb) => cb(now)));
  }
}

let db = -40;
let analysers = 0;
/** Live connections from any equaliser end to an analyser. */
let joined = 0;
function fakeEq() {
  const context = {
    sampleRate: 48000,
    createAnalyser: () => {
      analysers++;
      return { frequencyBinCount: 2048, getFloatFrequencyData: (a: Float32Array) => { a.fill(db); } };
    },
  };
  const end = () => ({ context, connect: () => { joined++; }, disconnect: () => { joined--; } });
  return { input: end(), output: end() };
}

let nodes: object[] = [];
let lineTos = 0;
let fills = 0;
const ctx2d = new Proxy({}, {
  get: (_t, key) => {
    if (key === 'lineTo') return () => { lineTos++; };
    if (key === 'fill') return () => { fills++; };
    if (key === 'createLinearGradient') return () => ({ addColorStop: () => {} });
    return () => {};
  },
  set: () => true,
});

beforeEach(() => {
  frames = []; now = 0; db = -40; analysers = 0; joined = 0;
  nodes = [fakeEq()];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx2d as never);
  useAudioStore.setState({ toneEngineInstance: { getEffectNodes: () => nodes } as never });
  useSettingsStore.setState({ eqSpectrum: true });
  _setSoundingForTest(true);
});
afterEach(() => {
  cleanup();
  _setSoundingForTest(false);
  useAudioStore.setState({ toneEngineInstance: null });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const curve = (active = true) => (
  <ViewActiveContext.Provider value={active}><EQCurve effectId="eq" bands={BANDS} /></ViewActiveContext.Provider>
);
/** Shapes filled by one frame. */
function shapesPerDraw(): number {
  fills = 0; lineTos = 0;
  run(1);
  return fills;
}

describe('spectrum behind the equaliser curve', () => {
  it('taps connect on open and are gone on close', () => {
    const view = render(curve());
    run();
    expect([analysers, joined]).toEqual([2, 2]);
    view.unmount();
    expect(joined).toBe(0);
  });

  it('nothing is connected while the view is off screen, the app is silent or the switch is off', () => {
    const view = render(curve(false));
    run();
    expect(analysers).toBe(0);
    view.rerender(curve(true));
    run();
    expect(joined).toBe(2);
    act(() => _setSoundingForTest(false));
    run();
    expect(joined).toBe(0);
    act(() => _setSoundingForTest(true));
    run();
    expect(joined).toBe(2);
    act(() => useSettingsStore.getState().setEqSpectrum(false));
    run();
    expect(joined).toBe(0);
  });

  it('follows the equaliser when a chain rebuild replaces its node', () => {
    render(curve());
    run();
    nodes = [fakeEq()];
    run();
    expect([analysers, joined]).toEqual([4, 2]);
  });

  it('a sounding signal is drawn; a silent one draws no line', () => {
    render(curve());
    run();
    // The marker dot, the response area and the spectrum area.
    expect(shapesPerDraw()).toBe(3);
    db = -Infinity;
    expect(shapesPerDraw()).toBe(2); // the frame that clears it
    expect(shapesPerDraw()).toBe(0); // and no redraw after it
    expect(lineTos).toBe(0);
  });
});
