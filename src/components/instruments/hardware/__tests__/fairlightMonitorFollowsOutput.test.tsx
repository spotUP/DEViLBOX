/**
 * The Fairlight monitor shows the sounding output of the instrument: it moves while a voice sounds, stands still and
 * runs nothing when silent, stops when hidden and on unmount, and the light pen still draws meanwhile.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useInstrumentStore } from '@stores';
import { WAVE_NAMES, cmiTriggeredWindow } from '@engine/cmi/cmi-dsp-utils';
import { CMIPanelFace, type CMIPanelFaceProps } from '../cmi/CMIPanelFace';
import { CMI_GRID_WIDTH, cmiPagePicture, type CmiMonitorState, type CmiPage } from '../cmi/cmiMonitorPages';
import { CMIHardware } from '../CMIHardware';

const engine = vi.hoisted(() => {
  const analyser = { getLongWaveform: (): Float32Array | null => null, dropLongWaveform: (): void => undefined };
  return { instruments: new Map<number, unknown>(), analyser, getInstrumentAnalyser: (id: number): typeof analyser | null => (id === 4 ? analyser : null) };
});
vi.mock('@engine/ToneEngine', async (original) => ({ ...(await original<Record<string, unknown>>()), getToneEngine: () => engine }));

const RATE = 48000, WINDOW = 4096;
/** A window of the output: a tone with an overtone (several zero crossings per cycle when `overtone` is high). */
const tone = (hz: number, phase = 0, overtone = 0): Float32Array =>
  Float32Array.from({ length: WINDOW }, (_, i) => {
    const t = (2 * Math.PI * hz * i) / RATE + phase;
    return (Math.sin(t) + overtone * Math.sin(3 * t + 1)) / (1 + overtone) * 0.8;
  });
const C3 = 130.81, C7 = 2093;

const stored = Float32Array.from({ length: 128 * 4 }, (_, i) => Math.sin((2 * Math.PI * i) / 128) * 0.9);
const monitor = (page: CmiPage, format: 'A' | 'B' = 'A'): Omit<CmiMonitorState, 'entry'> => ({
  page, waveNames: WAVE_NAMES, wave: 4, memory: stored, harmonics: new Array<number>(32).fill(0.5),
  params: [{ key: 'volume', title: 'Level', value: 200, max: 255, readout: '200' }],
  modes: ['Gate', 'Trigger', 'Loop'], mode: 0, envelope: [{ x: 0, y: 0 }, { x: 10, y: 1 }],
  segment: 1, pen: null, display: { format, from: 1, to: 4, step: 1 }, library: { category: '', sample: '' }, sampleName: '', message: '',
});
const face = (over: Partial<CMIPanelFaceProps> = {}): CMIPanelFaceProps => ({
  width: 768, scale: 1, monitor: monitor('5'), faders: [], voices: [],
  onCommand: vi.fn(), onPenDrag: vi.fn(), onFader: vi.fn(), onFile: vi.fn(), ...over,
});

/** The frames asked for and not yet run; `step` runs them like the browser would. */
let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
const step = (): void => {
  const due = [...frames.values()];
  frames.clear();
  act(() => due.forEach((run) => run(0)));
};
const settle = (): void => { for (let i = 0; i < 40 && frames.size; i++) step(); };
/** One number per painted picture. */
let painted: number[] = [];
let watchers: IntersectionObserverCallback[] = [];
const show = (isIntersecting: boolean): void => act(() => watchers.forEach((tell) => tell([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver)));

beforeEach(() => {
  frames = new Map(); nextFrame = 1; painted = []; watchers = [];
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ categories: [] })));
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { frames.set(nextFrame, run); return nextFrame++; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  vi.stubGlobal('IntersectionObserver', class {
    private readonly tell: IntersectionObserverCallback;
    constructor(tell: IntersectionObserverCallback) { this.tell = tell; }
    observe(): void { watchers.push(this.tell); }
    disconnect(): void { watchers = watchers.filter((w) => w !== this.tell); }
  });
  const tube = {
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: (image: { data: Uint8ClampedArray }) => {
      let hash = 0;
      for (let i = 3; i < image.data.length; i += 4) if (image.data[i]) hash = (hash * 31 + i) >>> 0;
      painted.push(hash);
    },
    setTransform: () => undefined, clearRect: () => undefined, drawImage: () => undefined,
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(tube as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 512, height: 256 } as DOMRect);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  engine.instruments.clear();
});

describe('Fairlight output window', () => {
  it('starts at the same point of the cycle whatever the phase, for C-3, a high note and a wave with several zero crossings', () => {
    for (const [hz, overtone] of [[C3, 0], [C7, 0], [220, 0.9], [C3, 0.9]] as const) {
      const period = RATE / hz;
      const windows = [0, 1.3, 2.9, 4.4].map((phase) => {
        const shown = cmiTriggeredWindow(tone(hz, phase, overtone));
        if (!shown) throw new Error(`${hz} Hz is taken for silence`);
        return shown;
      });
      for (const shown of windows) {
        expect(Math.abs(shown.length - 2 * period), `${hz} Hz length`).toBeLessThanOrEqual(3);
        // one sample of the note apart at most
        const apart = Math.max(...Array.from({ length: Math.min(shown.length, windows[0].length) }, (_, i) => Math.abs(shown[i] - windows[0][i])));
        expect(apart, `${hz} Hz with overtone ${overtone}`).toBeLessThan(hz > 1000 ? 0.45 : 0.2);
      }
    }
  });

  it('is nothing for silence, and a fixed stretch for noise', () => {
    expect(cmiTriggeredWindow(new Float32Array(WINDOW))).toBeNull();
    let seed = 1;
    const noise = Float32Array.from({ length: WINDOW }, () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; });
    expect(cmiTriggeredWindow(noise)?.length).toBeGreaterThan(8);
  });
});

describe('Fairlight monitor picture with the output', () => {
  const live = (hz: number): Float32Array => cmiTriggeredWindow(tone(hz)) ?? new Float32Array(2);
  const bits = (page: CmiPage, format: 'A' | 'B', output: Float32Array | null): Uint8Array => cmiPagePicture({ ...monitor(page, format), entry: '' }, true, output).bits;

  it('shows the output on every page with a waveform, one bit per dot, and differently for another note', () => {
    for (const [page, format] of [['5', 'A'], ['6', 'A'], ['D', 'A'], ['D', 'B']] as const) {
      const still = bits(page, format, null), low = bits(page, format, live(C3)), high = bits(page, format, live(C7));
      expect(low.every((b) => b === 0 || b === 1)).toBe(true);
      expect(low, `page ${page} ${format}`).not.toEqual(still);
      expect(high, `page ${page} ${format}`).not.toEqual(low);
    }
  });

  it('leaves the pages without a waveform as they are', () => {
    for (const page of ['1', '2', '4', '7'] as const) expect(bits(page, 'A', live(C3))).toEqual(bits(page, 'A', null));
  });

  it('keeps the stored wave on the pen field of page 6 untouched', () => {
    const still = bits('6', 'A', null), sounding = bits('6', 'A', live(C3));
    let lit = 0;
    for (let y = 24; y <= 168; y++) {
      for (let x = 16; x <= 496; x++) {
        lit += still[y * CMI_GRID_WIDTH + x];
        expect(sounding[y * CMI_GRID_WIDTH + x]).toBe(still[y * CMI_GRID_WIDTH + x]);
      }
    }
    expect(lit).toBeGreaterThan(480); // the frame and the wave are there
  });
});

describe('Fairlight monitor while the instrument sounds', () => {
  it('paints a new picture every frame, and another picture for another note', () => {
    let output = tone(C3);
    const signal = vi.fn(() => output);
    render(<CMIPanelFace {...face({ sounding: true, signal })} />);
    expect(frames.size).toBe(1);
    step(); step();
    const before = painted.length, low = painted[painted.length - 1];
    output = tone(C7);
    for (let i = 0; i < 20; i++) step(); // the afterglow of the old trace is gone
    expect(painted.length).toBe(before + 20);
    expect(painted[painted.length - 1]).not.toBe(low);
    expect(frames.size).toBe(1);
  });

  it('stands still and runs no frame when silent, and never asks for the output', () => {
    const signal = vi.fn(() => tone(C3));
    render(<CMIPanelFace {...face({ signal })} />);
    expect(painted.length).toBe(1);
    expect(frames.size).toBe(0);
    expect(signal).not.toHaveBeenCalled();
  });

  it('follows the tail after the voices are off, then shows the page as before and stops', () => {
    let output = tone(C3);
    const signal = vi.fn(() => output);
    const props = face({ signal });
    const { rerender } = render(<CMIPanelFace {...props} />);
    const still = painted[0];
    rerender(<CMIPanelFace {...props} sounding />);
    step();
    expect(painted[painted.length - 1]).not.toBe(still);
    rerender(<CMIPanelFace {...props} sounding={false} />);
    step(); step();
    expect(frames.size).toBe(1); // still heard
    output = new Float32Array(WINDOW);
    settle();
    expect(frames.size).toBe(0);
    expect(painted[painted.length - 1]).toBe(still);
    const calls = signal.mock.calls.length;
    step();
    expect(signal.mock.calls.length).toBe(calls);
  });

  it('stops on unmount', () => {
    const { unmount } = render(<CMIPanelFace {...face({ sounding: true, signal: () => tone(C3) })} />);
    expect(frames.size).toBe(1);
    unmount();
    expect(frames.size).toBe(0);
    expect(watchers).toHaveLength(0);
  });

  it('stops while the panel is hidden and goes on when it shows again', () => {
    const signal = vi.fn(() => tone(C3));
    render(<CMIPanelFace {...face({ sounding: true, signal })} />);
    step();
    show(false);
    settle();
    expect(frames.size).toBe(0);
    const calls = signal.mock.calls.length;
    show(true);
    expect(frames.size).toBe(1);
    step();
    expect(signal.mock.calls.length).toBeGreaterThan(calls);
  });

  it('lets the light pen draw meanwhile', () => {
    const props = face({ monitor: monitor('6'), sounding: true, signal: () => tone(C3) });
    render(<CMIPanelFace {...props} />);
    step();
    const tube = screen.getByTestId('cmi-monitor');
    act(() => { tube.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 256, clientY: 96 })); });
    act(() => { tube.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 300, clientY: 60 })); });
    expect(vi.mocked(props.onPenDrag).mock.calls.map((c) => `${c[0]}:${c[3]}`)).toEqual(['wave:start', 'wave:move']);
    expect(frames.size).toBe(1);
  });
});

describe('Fairlight panel and the analyser of its instrument', () => {
  let voices: ((status: Int32Array) => void)[] = [];
  const sound = (on: boolean): void => act(() => voices.forEach((tell) => tell(Int32Array.from({ length: 64 }, (_, i) => (on && i === 0 ? 1 : 0)))));
  const open = (): (() => void) => render(<CMIHardware parameters={{ wave_select: 2 }} onParamChange={vi.fn()} onTextParamChange={vi.fn()} instrumentId={4} />).unmount;

  beforeEach(() => {
    voices = [];
    // a synth that takes every call and reports its voices
    const synth = new Proxy({}, {
      get: (_, name) => (name === 'onVoiceStatus'
        ? (tell: (status: Int32Array) => void) => { voices.push(tell); return () => { voices = voices.filter((v) => v !== tell); }; }
        : () => undefined),
    });
    engine.instruments.set((4 << 16) | 0xffff, synth);
    useInstrumentStore.setState({ instruments: [{ id: 4, name: 'Fairlight test', synthType: 'MAMECMI', parameters: {} }] as unknown as ReturnType<typeof useInstrumentStore.getState>['instruments'] });
  });

  it('is never asked for while the instrument is silent', () => {
    const asked = vi.spyOn(engine, 'getInstrumentAnalyser');
    const close = open();
    close();
    expect(asked).not.toHaveBeenCalled();
    expect(frames.size).toBe(0);
  });

  it('is read while a voice sounds, and its tap is removed when the panel closes', () => {
    const read = vi.spyOn(engine.analyser, 'getLongWaveform').mockImplementation(() => tone(C3));
    const drop = vi.spyOn(engine.analyser, 'dropLongWaveform');
    const close = open();
    sound(true);
    step();
    expect(read).toHaveBeenCalled();
    expect(frames.size).toBe(1);
    close();
    expect(drop).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it('is one tap for the window and Pop Out, and the one left open keeps its picture', () => {
    const asked = vi.spyOn(engine, 'getInstrumentAnalyser');
    const read = vi.spyOn(engine.analyser, 'getLongWaveform').mockImplementation(() => tone(C3));
    const closeWindow = open();
    open();
    sound(true);
    step();
    expect(frames.size).toBe(2);
    expect(new Set(asked.mock.results.map((r) => r.value))).toEqual(new Set([engine.analyser]));
    closeWindow();
    const calls = read.mock.calls.length;
    step();
    expect(read.mock.calls.length).toBe(calls + 1);
    expect(frames.size).toBe(1);
  });
});
