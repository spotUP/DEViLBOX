/**
 * The VFX effect plot. The line is the chip's measured answer to one click (vfxCurves.ts); here the measurement is
 * replaced, and the real panel must ask for it with the bytes the chip gets, draw it on the real CurveCanvas, and
 * ask and draw again when a knob moves. The chip itself is tested in src/engine/__tests__/vfxEffectsChip.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, waitFor, cleanup } from '@testing-library/react';
import { VFXFrontPanel } from '../../hardware/VFXFrontPanel';
import { vfxImpulsePlot, vfxInputPair, vfxSettingBytes, VFX_PLOT_POINTS, VFX_PLOT_SECONDS, type VFXImpulseMeasure } from '../vfxCurves';
import type { VFXEffect } from '@/engine/vfx/vfxEffectTable';

const TABLE: VFXEffect[] = [{
  name: 'Large Hall Reverb', firmwareName: 'LARGE.HALL.REVRB', defaults: [80, 40, 100, 13, 0, 0, 0, 0, 64, 32],
  fields: [
    { setting: 0, mask: 0x7f, shift: 0, min: 0, max: 99, default: 80, label: 'Decay Time', firmwareLabel: 'DECAY-TIME', page: 'Reverb', modulation: false },
    { setting: 4, mask: 0xf0, shift: 4, min: 0, max: 1, default: 0, label: 'FX2 Mode', firmwareLabel: 'FX2-MODE', page: 'Effect', modulation: false, options: ['Normal Stereo Send', 'Left Wet/Right Dry'] },
  ],
}];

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
    cb: (e: Array<{ contentRect: { width: number; height: number } }>) => void;
    constructor(cb: (e: Array<{ contentRect: { width: number; height: number } }>) => void) { this.cb = cb; }
    observe() { this.cb([{ contentRect: { width: 300, height: 84 } }]); }
    disconnect() {}
  });
  // Only the CurveCanvas canvas (full-width style) is recorded; knob canvases get a silent context.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return (this.style.width === '100%' ? ctxStub : noopCtx) as never;
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('VFX effect plot numbers', () => {
  it('the setting bytes are the firmware defaults with the stored knobs put in', () => {
    expect([...vfxSettingBytes(TABLE[0], [])]).toEqual(TABLE[0].defaults);
    expect([...vfxSettingBytes(TABLE[0], [0, 1])]).toEqual([0, 40, 100, 13, 16, 0, 0, 0, 64, 32]);
  });

  it('Voice Output picks the input pair', () => {
    expect([0, 0.5, 1].map(vfxInputPair)).toEqual([0, 1, 2]);
  });

  it('levels become dB over the measured time, and silence is said, not drawn as a guess', () => {
    const levels = new Float32Array(VFX_PLOT_POINTS);
    levels[0] = 1; levels[120] = 0.1;
    const plot = vfxImpulsePlot(levels, 1);
    expect(plot.curve.xDomain[1]).toBeCloseTo(VFX_PLOT_SECONDS, 9);
    expect(VFX_PLOT_SECONDS).toBeCloseTo(2, 2);
    expect(plot.series[0].points[0]).toEqual([0, 0]);
    expect(plot.series[0].points[120][1]).toBeCloseTo(-20, 4);
    expect(plot.series[0].points[1][1]).toBe(-96);
    expect(plot.readout).toContain('FX1');
    expect(plot.readout).toContain('highest 0.0 dB');
    expect(plot.readout).toContain('for 1.01 s');
    expect(vfxImpulsePlot(new Float32Array(VFX_PLOT_POINTS), 2).readout).toContain('FX2, no output');
  });
});

describe('the VFX panel draws the measured answer and follows its knobs', () => {
  // a made-up chip: the tail is as long as setting byte 0
  const measure = vi.fn<VFXImpulseMeasure>((_effect, settings) => Float32Array.from({ length: VFX_PLOT_POINTS }, (_, i) => (i <= settings[0] ? 0.5 : 0)));
  const panel = (parameters: Record<string, number>) =>
    <VFXFrontPanel parameters={parameters} onParamChange={() => {}} effectTable={TABLE} measureImpulse={measure} />;
  const ON = { effect: 1 / 22, output: 0.5 };

  it('asks the chip with the stored bytes, draws, and redraws a different line when Decay Time moves', async () => {
    measure.mockClear();
    const { container, rerender } = render(panel(ON));
    await waitFor(() => expect(strokes.length).toBeGreaterThan(0));
    expect(measure.mock.calls[0][0]).toBe(0);
    expect([...measure.mock.calls[0][1]]).toEqual(TABLE[0].defaults);
    expect(measure.mock.calls[0][2]).toBe(1);
    expect(container.querySelector('[data-effect-plot-note]')!.textContent).toContain('Effect answer to one click');
    const before = strokes.slice(-1)[0];
    strokes = [];
    rerender(panel({ ...ON, fx1: 0.2 }));
    await waitFor(() => expect(strokes.length).toBeGreaterThan(0));
    expect(measure.mock.calls.slice(-1)[0][1][0]).toBe(20);
    expect(strokes.slice(-1)[0]).not.toEqual(before);
  });

  it('a knob move inside the same step does not ask the chip again', async () => {
    measure.mockClear();
    const { rerender } = render(panel({ ...ON, fx1: 0.2 }));
    await waitFor(() => expect(measure).toHaveBeenCalledTimes(1));
    rerender(panel({ ...ON, fx1: 0.201 }));
    await new Promise((done) => setTimeout(done, 200));
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it('effect off, and a chip that gives no answer, are said and nothing is drawn', async () => {
    const off = render(panel({ effect: 0 }));
    expect(off.container.querySelector('[data-effect-plot-note]')!.textContent).toBe('Effect off: nothing to plot');
    off.unmount();
    const silent = render(<VFXFrontPanel parameters={ON} onParamChange={() => {}} effectTable={TABLE} measureImpulse={() => null} />);
    await waitFor(() => expect(silent.container.querySelector('[data-effect-plot-note]')!.textContent).toContain('No answer'));
    expect(silent.container.querySelector('canvas[style*="100%"]')).toBeNull();
  });
});
