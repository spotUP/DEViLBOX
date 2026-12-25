// The D-50's curves follow the engine's laws, and the real panel draws them and stores what it changes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { D50_INIT_PATCH } from '@/engine/d50/d50Patch';
import { D50Controls } from '../../controls/D50Controls';
import { d50AmplifierEnvelope, d50EqualizerDb, d50FilterEnvelope, d50LfoHz, d50WavePoints } from '../d50Curves';

let synths: Array<[number, unknown]> = [];
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ instruments: new Map(synths) }) }));

let strokes: number[][] = [];
let path: number[] = [];
const noop = new Proxy({} as Record<string, unknown>, { get: () => () => undefined, set: () => true });
const recorder = new Proxy({} as Record<string, unknown>, {
  get: (_t, prop: string) => {
    if (prop === 'beginPath') return () => { path = []; };
    if (prop === 'moveTo' || prop === 'lineTo') return (x: number, y: number) => { path.push(Math.round(x * 100), Math.round(y * 100)); };
    if (prop === 'stroke') return () => { if (path.length > 40) strokes.push([...path]); };
    return () => undefined;
  },
  set: () => true,
});
beforeEach(() => {
  strokes = []; synths = [];
  vi.stubGlobal('ResizeObserver', class {
    cb: (e: Array<{ contentRect: { width: number } }>) => void;
    constructor(cb: (e: Array<{ contentRect: { width: number } }>) => void) { this.cb = cb; }
    observe() { this.cb([{ contentRect: { width: 300 } }]); }
    unobserve() { /* nothing to stop */ }
    disconnect() { /* nothing to stop */ }
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return (this.style.width === '100%' ? recorder : noop) as never;
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const bytes = (o: Record<number, number>) => (byte: number) => o[byte] ?? 0;

describe('D-50 curve laws', () => {
  it('halves the pulse every 25 steps down to a sixteenth', () => {
    const duty = (pulseWidth: number) => d50WavePoints({ sawtooth: false, pulseWidth, cutoff: 100, resonance: 0 }, 4000).filter(([, y]) => y > 0).length / 4001;
    expect(duty(0)).toBeCloseTo(0.5, 2);
    expect(duty(25)).toBeCloseTo(0.25, 2);
    expect(duty(50)).toBeCloseTo(0.125, 2);
    expect(duty(100)).toBeCloseTo(0.0625, 2);
  });
  it('closes the filter by rounding and then fading the wave, and rings with resonance', () => {
    const peak = (cutoff: number, resonance = 0) => Math.max(...d50WavePoints({ sawtooth: false, pulseWidth: 0, cutoff, resonance }).map(([, y]) => y));
    expect(peak(37)).toBeCloseTo(1, 3);
    expect(peak(33)).toBeCloseTo(0.5, 3);
    expect(peak(70, 30)).toBeGreaterThan(1.3);
  });
  it('times the amplifier attack as measured on the original: Time 1 at 70 is a good second', () => {
    const attack = (time: number) => d50AmplifierEnvelope(bytes({ 39: time, 44: 100 })).times[0];
    expect(attack(70)).toBeGreaterThan(0.89);
    expect(attack(70)).toBeLessThan(1.1);
    expect(attack(60) / attack(50)).toBeCloseTo(2 ** 1.25, 5);
    expect(d50FilterEnvelope(bytes({ 18: 100, 22: 50, 27: 100 })).times[0]).toBeGreaterThan(0.1);
  });
  it('runs the LFO from a fortieth of a hertz to 24.4 hertz', () => {
    expect(d50LfoHz(0)).toBeCloseTo(0.0238, 3);
    expect(d50LfoHz(100)).toBeCloseTo(24.4, 1);
  });
  it('gives half of a boost back as headroom', () => {
    const flat = { 38: 12, 41: 12 };
    expect(d50EqualizerDb(bytes(flat), 1000)).toBeCloseTo(0, 5);
    expect(d50EqualizerDb(bytes({ ...flat, 41: 24, 39: 8, 40: 8 }), 1000)).toBeCloseTo(6, 5);
    expect(d50EqualizerDb(bytes({ ...flat, 38: 24, 37: 8 }), 15000)).toBeCloseTo(-6, 1);
  });
});

describe('D-50 knob panel', () => {
  const panel = (parameters: Record<string, unknown>, onChange = vi.fn()) => ({
    onChange, ...render(<D50Controls config={{ parameters }} onChange={onChange} instrumentId={7} />),
  });

  it('draws the filter wave again when the cutoff moves', () => {
    const drawn = (b13: number) => {
      strokes = [];
      const { getByText } = panel({ b13 });
      fireEvent.click(getByText('Upper Partial 1'));
      const all = JSON.stringify(strokes);
      expect(strokes.length).toBeGreaterThanOrEqual(4);
      cleanup();
      return all;
    };
    expect(drawn(40)).not.toBe(drawn(90));
  });

  it('stores numbers, only for what changed, and the bytes of an older song instead of its knobs', () => {
    const { getByLabelText, onChange } = panel({ cutoff: 1, b0: D50_INIT_PATCH[0] });
    fireEvent.change(getByLabelText('Patch Name'), { target: { value: 'Ab' } });
    const next = onChange.mock.calls[0][0].parameters as Record<string, unknown>;
    expect(next).toMatchObject({ b384: 1, b385: 28, b13: 100, b269: 100 });
    expect(next).not.toHaveProperty('cutoff');
    expect(next).not.toHaveProperty('b14');
    expect(Object.values(next).every((v) => typeof v === 'number')).toBe(true);
  });

  it('says so when the wave ROMs are missing, and is silent when they are in', () => {
    synths = [[7 << 16, { getStatus: () => ({ initialized: true, romLoaded: false, activeVoices: 0 }) }]];
    expect(panel({}).getByRole('status').textContent).toContain('PCM wave ROMs');
    cleanup();
    synths = [[7 << 16, { getStatus: () => ({ initialized: true, romLoaded: true, activeVoices: 0 }) }]];
    expect(panel({}).queryByRole('status')).toBeNull();
  });
});
