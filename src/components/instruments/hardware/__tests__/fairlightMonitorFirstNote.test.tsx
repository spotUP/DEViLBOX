/**
 * "nothing moves" on the Fairlight monitor (owner, 2026-12-26, after a page reload): the panel opened before the synth
 * existed. ToneEngine builds a CMISynth on its first note, so the panel must find it then, and again when it is
 * replaced. The note goes through the real keyboard path: triggerPolyNoteAttack, triggerNoteAttack, getInstrument.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import type { InstrumentConfig } from '@typedefs/instrument';

type Tell = (status: Int32Array) => void;
const live = vi.hoisted(() => ({ engine: null as unknown, build: (): unknown => null }));

vi.mock('tone', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  getContext: () => ({ rawContext: { currentTime: 0 } }), immediate: () => 0, now: () => 0,
}));
vi.mock('@engine/ToneEngine', async (original) => ({ ...(await original<Record<string, unknown>>()), getToneEngine: () => live.engine }));
vi.mock('@engine/InstrumentFactory', async (original) => ({
  ...(await original<Record<string, unknown>>()), InstrumentFactory: { createInstrument: () => live.build() },
}));

import { ToneEngine } from '@engine/ToneEngine';
import { VoiceAllocator } from '@engine/audio/VoiceAllocator';
import { useInstrumentStore } from '@stores';
import { CMIHardware } from '../CMIHardware';

/** The parts of CMISynth the engine and the panel use; it reports its voices like the worklet does. */
class FakeCmi {
  readonly name = 'CMISynth';
  readonly output = {};
  listeners: Tell[] = [];
  private gate = 0;
  onVoiceStatus(tell: Tell): () => void {
    this.listeners.push(tell);
    return () => { this.listeners = this.listeners.filter((l) => l !== tell); };
  }
  triggerAttack(): void { this.gate = 1; }
  triggerRelease(): void { this.gate = 0; }
  poll(): void { act(() => this.listeners.forEach((tell) => tell(Int32Array.from({ length: 64 }, (_, i) => (i === 0 ? this.gate : 0))))); }
  loadSampleAll(): void { /* fake */ }
  setTextParam(): void { /* fake */ }
  set(): void { /* fake */ }
  dispose(): void { this.listeners = []; }
}

const config = (id: number): InstrumentConfig =>
  ({ id, name: 'Fairlight test', type: 'synth', synthType: 'MAMECMI', volume: -6, pan: 0, effects: [], parameters: {} }) as unknown as InstrumentConfig;

let built: FakeCmi[] = [];
let engine: ToneEngine;
let frames = new Map<number, FrameRequestCallback>();
const wave = Float32Array.from({ length: 4096 }, (_, i) => Math.sin(i / 58));
const readOutput = vi.fn(() => wave);
const step = (): void => {
  const due = [...frames.values()];
  frames.clear();
  act(() => due.forEach((run) => run(0)));
};
const play = (id = 4): void => act(() => engine.triggerPolyNoteAttack(id, 'C3', 1, config(id)));
const open = (id = 4): (() => void) =>
  render(<CMIHardware parameters={{ wave_select: 2 }} onParamChange={vi.fn()} onTextParamChange={vi.fn()} instrumentId={id} />).unmount;

beforeEach(() => {
  built = []; frames = new Map(); readOutput.mockClear();
  let next = 1;
  live.build = () => { const synth = new FakeCmi(); built.push(synth); return synth; };
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ categories: [] })));
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { frames.set(next, run); return next++; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: () => undefined, setTransform: () => undefined, clearRect: () => undefined, drawImage: () => undefined,
  } as never);
  // The real engine methods over empty state: only the audio graph is left out
  const fields = Object.assign(Object.create(ToneEngine.prototype) as Record<string | symbol, unknown>, {
    voiceAllocator: new VoiceAllocator(100, 16),
    amigaPeriodSong: false, lastTriggerTime: 0, globalDetuneCents: 0, globalPlaybackRate: 1, _nativeContext: null,
    getImmediateTime: () => 0, getSafeTime: () => 0,
    buildInstrumentEffectChain: async () => undefined, disposeInstrumentEffectChain: () => undefined,
    getInstrumentAnalyser: () => ({ getLongWaveform: readOutput, dropLongWaveform: () => undefined }),
  });
  engine = new Proxy(fields, { get: (t, k) => (k in t ? t[k] : (t[k] = new Map())) }) as unknown as ToneEngine;
  live.engine = engine;
  useInstrumentStore.setState({ instruments: [config(4)] });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Fairlight monitor opened before the first note', () => {
  it('moves on the first note played after a page reload', () => {
    open();
    expect(built).toHaveLength(0);
    play();
    expect(built).toHaveLength(1);
    built[0].poll();
    step();
    expect(readOutput).toHaveBeenCalled();
    expect(frames.size).toBe(1);
  });

  it('follows the new synth when the engine replaces it', () => {
    play();
    open();
    act(() => engine.disposeInstrument(4));
    play();
    expect(built).toHaveLength(2);
    built[1].poll();
    step();
    expect(readOutput).toHaveBeenCalled();
    expect(built[1].listeners).toHaveLength(1);
  });

  it('moves in the create dialog, whose instrument (-1) is not in the store', () => {
    open(-1);
    play(-1);
    built[0].poll();
    step();
    expect(readOutput).toHaveBeenCalled();
  });

  it('leaves another instrument alone, and lets go when it closes', () => {
    const close = open();
    play(5);
    expect(built[0].listeners).toHaveLength(0);
    play();
    expect(built[1].listeners).toHaveLength(1);
    close();
    expect(built[1].listeners).toHaveLength(0);
    act(() => engine.disposeInstrument(4));
    play();
    expect(built[2].listeners).toHaveLength(0);
  });
});
