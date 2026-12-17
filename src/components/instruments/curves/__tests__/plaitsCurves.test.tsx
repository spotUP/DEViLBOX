/**
 * Plaits Low Pass Gate curve models (laws from plaits-wasm/upstream/plaits/dsp voice.cc + envelope.h) and
 * reachability: PlaitsControls renders the real CurveCanvas on a recording 2D context, and a Decay change redraws.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act } from '@testing-library/react';
import { plaitsGateTrace, plaitsPlots } from '../plaitsCurves';
import { PlaitsControls } from '../../controls/PlaitsControls';
import { DEFAULT_PLAITS } from '@/engine/plaits/PlaitsSynth';

describe('plaits gate models', () => {
  it('a pinged gate opens fully, then closes; the cutoff follows state^4', () => {
    const tr = plaitsGateTrace(DEFAULT_PLAITS);
    expect(tr.bypassed).toBe(false);
    expect(Math.max(...tr.gain)).toBeGreaterThan(0.9);
    expect(tr.gain[tr.gain.length - 1]).toBeLessThan(0.01);
    // Peak cutoff (state ~1, colour 0.5): (0.003 + 0.3 + 0.02) * 48000
    expect(Math.max(...tr.cutoffHz)).toBeGreaterThan(14000);
    expect(Math.max(...tr.cutoffHz)).toBeLessThanOrEqual(0.323 * 48000 + 1);
  });

  it('decay 0 is short, decay 1 is long', () => {
    const short = plaitsGateTrace({ ...DEFAULT_PLAITS, decay: 0 });
    const long = plaitsGateTrace({ ...DEFAULT_PLAITS, decay: 1 });
    expect(long.t.length).toBeGreaterThan(short.t.length * 10);
  });

  it('the internal envelope falls by (1 - 2 * short_decay) per block', () => {
    const tr = plaitsGateTrace({ ...DEFAULT_PLAITS, decay: 0.5 });
    const shortDecay = (200 * 12) / 48000 * 2 ** (-48 / 12);
    expect(tr.envelope[0]).toBeCloseTo(1 - 2 * shortDecay, 6);
  });

  it('neither jack patched bypasses the gate', () => {
    const tr = plaitsGateTrace({ ...DEFAULT_PLAITS, triggerPatched: 0, levelPatched: 0 });
    expect(tr.bypassed).toBe(true);
    expect(plaitsPlots({ ...DEFAULT_PLAITS, triggerPatched: 0, levelPatched: 0 }, ['a'])[1].readout).toBe('Bypassed');
  });
});

let strokes: number[][] = [];
let path: number[] = [];
const noopCtx = new Proxy({} as Record<string, unknown>, { get: () => () => {}, set: () => true });
const ctxStub = new Proxy({} as Record<string, unknown>, {
  get: (_t, prop: string) => {
    if (prop === 'beginPath') return () => { path = []; };
    if (prop === 'moveTo' || prop === 'lineTo') return (x: number, y: number) => { path.push(Math.round(x * 100) / 100, Math.round(y * 100) / 100); };
    if (prop === 'stroke') return () => { if (path.length > 4) strokes.push([...path]); };
    return () => {};
  },
  set: () => true,
});

beforeEach(() => {
  strokes = [];
  vi.stubGlobal('ResizeObserver', class {
    cb: (e: Array<{ contentRect: { width: number } }>) => void;
    constructor(cb: (e: Array<{ contentRect: { width: number } }>) => void) { this.cb = cb; }
    observe() { this.cb([{ contentRect: { width: 300 } }]); }
    disconnect() {}
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return (this.style.width === '100%' ? ctxStub : noopCtx) as never;
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('PlaitsControls draws gate plots that follow their knob', () => {
  it('a Decay change redraws the gate plots', () => {
    const { rerender } = render(<PlaitsControls config={{ ...DEFAULT_PLAITS, decay: 0.1 }} onChange={() => {}} />);
    const before = strokes.slice();
    expect(before.length, 'plots were drawn').toBeGreaterThan(0);
    strokes = [];
    act(() => { rerender(<PlaitsControls config={{ ...DEFAULT_PLAITS, decay: 0.9 }} onChange={() => {}} />); });
    expect(strokes.length, 'the Decay change redrew').toBeGreaterThan(0);
    expect(strokes.some((s) => !before.some((b) => b.join() === s.join())), 'at least one stroke differs').toBe(true);
  });
});
