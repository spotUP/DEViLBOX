/**
 * Rings plot models (laws from rings/cv_scaler.cc and rings/dsp/part.cc) and reachability: RingsControls renders
 * the real CurveCanvas on a recording 2D context, and an attenuverter change redraws.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act } from '@testing-library/react';
import { RINGS_CHORDS, ringsChord, ringsChordIndex, ringsFm, ringsModulated, ringsPlots } from '../ringsCurves';
import { RingsControls } from '../../controls/RingsControls';
import { DEFAULT_RINGS } from '@/engine/rings/RingsSynth';

describe('rings models', () => {
  it('the chord table has 11 chords per polyphony row, with 8, 4 and 2 strings', () => {
    expect(RINGS_CHORDS.map((row) => row.length)).toEqual([11, 11, 11]);
    expect(RINGS_CHORDS.map((row) => row[0].length)).toEqual([8, 4, 2]);
  });

  it('Structure picks the chord, Polyphony picks the row (index 2 = 4 voices, index 3 = 3 voices)', () => {
    expect(ringsChordIndex(0)).toBe(0);
    expect(ringsChordIndex(1)).toBe(10);
    expect(ringsChord(0, 0)).toEqual(RINGS_CHORDS[0][0]);
    expect(ringsChord(1, 1)).toEqual([-12, 5, 7, 12]);
    expect(ringsChord(1, 2)).toEqual([-12, 12]);
    expect(ringsChord(1, 3)).toEqual([-12, 12]);
  });

  it('a centred attenuverter passes nothing; a full one drives the parameter to its limit', () => {
    expect(ringsModulated(0.3, 0.5, 1)).toBeCloseTo(0.3, 6);
    expect(ringsModulated(0.3, 1, 1)).toBe(1);
    expect(ringsModulated(0.3, 0, 1)).toBe(0);
    expect(ringsModulated(0.9, 1, 1, 0.9995)).toBe(0.9995);
  });

  it('frequency modulation is limited to 48 semitones each way', () => {
    expect(ringsFm(0.5, 1)).toBeCloseTo(0, 6);
    expect(ringsFm(1, 1)).toBe(48);
    expect(ringsFm(0, 1)).toBe(-48);
  });

  it('three plots: attenuverter transfer, modulation oscillator, quantized chord', () => {
    const plots = ringsPlots(DEFAULT_RINGS, ['a', 'b', 'c', 'd', 'e']);
    expect(plots.length).toBe(3);
    expect(plots[0].series.length).toBe(5);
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

describe('RingsControls draws plots that follow their knob', () => {
  it('a Structure Attenuverter change redraws the transfer plot', () => {
    const { rerender } = render(<RingsControls config={{ ...DEFAULT_RINGS, structureAmount: 0.5 }} onChange={() => {}} />);
    const before = strokes.slice();
    expect(before.length, 'plots were drawn').toBeGreaterThan(0);
    strokes = [];
    act(() => { rerender(<RingsControls config={{ ...DEFAULT_RINGS, structureAmount: 0.95 }} onChange={() => {}} />); });
    expect(strokes.length, 'the change redrew').toBeGreaterThan(0);
    expect(strokes.some((s) => !before.some((b) => b.join() === s.join())), 'at least one stroke differs').toBe(true);
  });
});
