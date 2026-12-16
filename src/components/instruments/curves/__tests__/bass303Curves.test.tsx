/**
 * Bass303 curve models (laws from bass303-wasm/upstream/bass303.c) and reachability: Bass303Controls renders the real
 * CurveCanvas on a recording 2D context, and a Cutoff change redraws the filter plot.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import {
  cutoffHz, decayMs, lowCutHz, tuneHz, slideMs, oscillator, driveTransfer, filterResponseDb, bass303Plots,
} from '../bass303Curves';
import { Bass303Controls } from '../../controls/Bass303Controls';
import { DEFAULT_BASS303, type Bass303Config } from '@/engine/bass303/Bass303Synth';
import { BASS303_PRESETS, bass303FromUpstream, bass303PresetIndex } from '@/engine/bass303/bass303Presets';

describe('Bass303 laws', () => {
  it('match the engine', () => {
    expect(cutoffHz(0)).toBeCloseTo(60);
    expect(cutoffHz(64 / 127)).toBeCloseTo(873.98, 0);
    expect(cutoffHz(1)).toBeCloseTo(2394, -1);
    expect(lowCutHz(0)).toBeCloseTo(350);
    expect(lowCutHz(1)).toBeCloseTo(100, 1);
    expect(decayMs(0)).toBeCloseTo(200);
    expect(decayMs(1)).toBeCloseTo(2000, 0);
    expect(tuneHz(64 / 127)).toBeCloseTo(440);
    expect(slideMs(0)).toBeCloseTo(0.4);
    expect(oscillator(0, 0, 0.25)).toBeCloseTo(-0.5);
    expect(Math.abs(oscillator(1, 0.5, 0.25))).toBeGreaterThan(0.5);
    expect(driveTransfer(0.5, 0, 0.3)).toBe(0.3);
    expect(Math.abs(driveTransfer(1, 0.5, 1))).toBeLessThan(1.1);
    expect(Math.abs(driveTransfer(1, 1, 1))).toBeLessThan(0.33);
  });

  it('resonance peaks the filter near cutoff', () => {
    const fc = cutoffHz(0.5);
    expect(filterResponseDb(0.5, 1, 0, fc)).toBeGreaterThan(filterResponseDb(0.5, 0, 0, fc) + 6);
  });

  it('every section has a plot, and every preset is found by its index', () => {
    const plots = bass303Plots((key) => DEFAULT_BASS303[key as keyof Bass303Config], ['a', 'b']);
    expect(Object.keys(plots).sort()).toEqual(['drive', 'engine', 'envelope', 'filter']);
    BASS303_PRESETS.forEach((p, i) => expect(bass303PresetIndex({ ...bass303FromUpstream(p), volume: 0.3 })).toBe(i));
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

describe('Bass303Controls draws plots that follow their knob', () => {
  it('a Cutoff change redraws the filter response', () => {
    const { rerender } = render(<Bass303Controls config={{ ...DEFAULT_BASS303, cutoff: 0.2 }} onChange={() => {}} />);
    const before = strokes.slice();
    expect(before.length).toBeGreaterThan(0);
    strokes = [];
    rerender(<Bass303Controls config={{ ...DEFAULT_BASS303, cutoff: 0.9 }} onChange={() => {}} />);
    const after = strokes.slice();
    expect(after.length).toBeGreaterThan(0);
    expect(after.some((s) => !before.some((b) => b.join() === s.join()))).toBe(true);
  });
});
