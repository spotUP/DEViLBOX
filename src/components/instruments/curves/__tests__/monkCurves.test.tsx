/**
 * Monk Vocal Synth curve models (laws from monk-wasm/upstream/dsp) and reachability: MonkControls renders the real
 * CurveCanvas on a recording 2D context, and a Vowel change redraws the formant plot.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act } from '@testing-library/react';
import {
  formantAt, formants, formantSpectrumDb, unisonVoices, delayTimes, echoLevel, envelopePoints, glideSemitonesPerSecond, monkPlots,
} from '../monkCurves';
import { MonkControls } from '../../controls/MonkControls';
import { DEFAULT_MONK, MONK_PARAMS, monkParamIndex } from '@/engine/monk/monkParams';

describe('monk curve models', () => {
  it('the vowel spline passes through a e i o u', () => {
    expect(formantAt(0, 0)).toBeCloseTo(280);
    expect(formantAt(1, 0.5)).toBeCloseTo(1150);
    expect(formantAt(2, 1)).toBeCloseTo(2950);
  });

  it('head size scales every formant 0.75 .. 1.25', () => {
    expect(formants(0.5, 0)[1]).toBeCloseTo(1150 * 0.75);
    expect(formants(0.5, 1)[1]).toBeCloseTo(1150 * 1.25);
  });

  it('the spectrum peaks at a formant', () => {
    const freqs = [300, 800, 1150, 1600];
    const db = formantSpectrumDb(0.5, 0.5, freqs);
    expect(Math.max(...db)).toBeCloseTo(0);
    expect(db[1]).toBeGreaterThan(db[3]);
  });

  it('unison voices spread symmetrically', () => {
    const v = unisonVoices(3, 20, 0.2, 0.5);
    expect(v.map((x) => x.cents)).toEqual([-20, 0, 20]);
    expect(v[0].headSize).toBeCloseTo(0.3);
    expect(unisonVoices(1, 20, 0.2, 0.5)[0].cents).toBe(0);
  });

  it('delay, echoes, envelope, glide follow the engine', () => {
    expect(delayTimes(0.5)[0]).toBeCloseTo((13653 * 1.05) / 44100);
    expect(echoLevel(0.8, 2)).toBeCloseTo(0.8 * 0.4);
    expect(envelopePoints(0, 0, 1, 0)[1][0]).toBeCloseTo(0.003);
    expect(glideSemitonesPerSecond(0)).toBe(Infinity);
    expect(glideSemitonesPerSecond(0.99)).toBeCloseTo(12);
  });

  it('every section but Output has a plot', () => {
    const plots = monkPlots((key) => DEFAULT_MONK.params[monkParamIndex(key)], ['a', 'b']);
    expect(Object.keys(plots).sort()).toEqual(['delay', 'envelope', 'pitch', 'unison', 'voice']);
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

describe('MonkControls draws plots that follow their knob', () => {
  const withVowel = (vowel: number) => {
    const params = [...DEFAULT_MONK.params];
    params[monkParamIndex('vowel')] = vowel;
    return { params, preset: -1 };
  };

  it('a Vowel change redraws the formant spectrum', () => {
    expect(MONK_PARAMS.length).toBe(DEFAULT_MONK.params.length);
    const { rerender } = render(<MonkControls config={withVowel(0)} onChange={() => {}} />);
    const before = strokes.slice();
    expect(before.length, 'plots were drawn').toBeGreaterThan(0);
    strokes = [];
    act(() => { rerender(<MonkControls config={withVowel(10000)} onChange={() => {}} />); });
    expect(strokes.length, 'the Vowel change redrew').toBeGreaterThan(0);
    const changed = strokes.some((s) => !before.some((b) => b.join() === s.join()));
    expect(changed, 'at least one stroke differs').toBe(true);
  });
});
