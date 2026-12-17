/**
 * Elements curve models: every closed form is checked against the vendored table it stands for
 * (elements-wasm/upstream/elements/resources.cc), and reachability: ElementsControls renders the real
 * CurveCanvas on a recording 2D context, and a Contour, Geometry or Oscillator Rate change redraws.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, act } from '@testing-library/react';
import {
  elementsEnvelope, elementsEnvelopePoints, elementsModes, elementsPlots, envExpo, envIncrement, envQuartic,
  envSeconds, fourDecades, stiffnessOf,
} from '../elementsCurves';
import { ElementsControls } from '../../controls/ElementsControls';
import { DEFAULT_ELEMENTS } from '@/engine/elements/ElementsSynth';

const resources = readFileSync(resolve(process.cwd(), 'elements-wasm/upstream/elements/resources.cc'), 'utf8');
const table = (name: string): number[] => {
  const m = new RegExp(`const float ${name}\\[\\] = \\{([^}]*)\\}`).exec(resources);
  if (!m) throw new Error(`table ${name} not found`);
  return m[1].split(',').map((s) => parseFloat(s)).filter((v) => !Number.isNaN(v));
};
const worst = (name: string, law: (x: number) => number, relative = false): number => {
  const t = table(name);
  expect(t.length, name).toBeGreaterThanOrEqual(257);
  let err = 0;
  for (let i = 0; i <= 256; i++) {
    const d = Math.abs(law(i / 256) - t[i]);
    err = Math.max(err, relative ? d / Math.abs(t[i]) : d);
  }
  return err;
};

describe('elements closed forms match the upstream tables', () => {
  it('envelope increments, shapes, decades and stiffness', () => {
    expect(worst('lut_env_increments', envIncrement, true)).toBeLessThan(1e-4);
    expect(worst('lut_env_quartic', envQuartic)).toBeLessThan(1e-5);
    expect(worst('lut_env_expo', envExpo)).toBeLessThan(1e-5);
    expect(worst('lut_4_decades', fourDecades, true)).toBeLessThan(1e-5);
    expect(worst('lut_stiffness', stiffnessOf)).toBeLessThan(1e-5);
  });
});

describe('elements models', () => {
  it('Contour: plucked below 0.4, sustained above 0.6, the sustain level sweeps between', () => {
    expect(elementsEnvelope(0)).toEqual({ attack: 0.15, decay: 0.15 * 1.8, sustain: 0, release: 0.15 * 1.8 });
    expect(elementsEnvelope(0.5).sustain).toBeCloseTo(0.5, 6);
    expect(elementsEnvelope(1).sustain).toBe(1);
    // the longest table time is 16000 blocks of 16 samples at 32 kHz
    expect(envSeconds(1)).toBeCloseTo(8, 2);
    const pts = elementsEnvelopePoints(0.2);
    expect(Math.max(...pts.map((p) => p[1]))).toBeCloseTo(1, 6);
    expect(pts[pts.length - 1][1]).toBeCloseTo(0, 6);
  });

  it('Geometry in the dead zone gives harmonic partials; higher stretches them, lower squeezes them', () => {
    const at = (geometry: number) => elementsModes({ ...DEFAULT_ELEMENTS, geometry });
    expect(at(0.27)[1].hz).toBeCloseTo(880, 6);
    expect(at(0.6)[1].hz).toBeGreaterThan(880);
    expect(at(0.1)[1].hz).toBeLessThan(880);
    for (const m of at(1)) expect(m.hz).toBeLessThan(0.49 * 32000);
  });

  it('Damping raises every Q, Brightness keeps the high partials ringing', () => {
    const low = elementsModes({ ...DEFAULT_ELEMENTS, damping: 0.2 });
    const high = elementsModes({ ...DEFAULT_ELEMENTS, damping: 0.8 });
    expect(high[0].q).toBeGreaterThan(low[0].q * 10);
    const dull = elementsModes({ ...DEFAULT_ELEMENTS, brightness: 0.1 });
    const bright = elementsModes({ ...DEFAULT_ELEMENTS, brightness: 0.9 });
    expect(bright[10].q).toBeGreaterThan(dull[10].q);
  });

  it('the String models show no modal bank', () => {
    const plots = elementsPlots({ ...DEFAULT_ELEMENTS, model: 1 }, ['a']);
    expect(plots.modes.series[0].points).toHaveLength(0);
    expect(plots.modes.readout).toBe('String models have no modal bank');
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

describe('ElementsControls draws plots that follow their knobs', () => {
  for (const [key, from, to] of [['contour', 0.1, 0.9], ['geometry', 0.2, 0.7], ['lfoRate', 0.2, 0.8]] as const) {
    it(`a ${key} change redraws`, () => {
      const { rerender } = render(<ElementsControls config={{ ...DEFAULT_ELEMENTS, [key]: from }} onChange={() => {}} />);
      const before = strokes.slice();
      expect(before.length, 'plots were drawn').toBeGreaterThan(0);
      strokes = [];
      act(() => { rerender(<ElementsControls config={{ ...DEFAULT_ELEMENTS, [key]: to }} onChange={() => {}} />); });
      expect(strokes.some((s) => !before.some((b) => b.join() === s.join())), 'at least one stroke differs').toBe(true);
    });
  }
});
