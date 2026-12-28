/** VL1-TUNE-LAW: the Tune slide, a controller and an automation lane move the pitch the real worklet plays, down and up around normal. */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { inlineWorkletImports } from '@/engine/__tests__/workletHarness';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { Pattern } from '@typedefs';

const now = vi.hoisted(() => ({ synth: null as null | { applyConfig(c: object): void } }));
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    instruments: new Map([[(1 << 16) | 0xffff, now.synth]]), instancesOf: () => [now.synth], getInstrumentSynthType: () => 'VL1',
    updateComplexSynthParameters: (_id: number, c: object) => now.synth!.applyConfig(c),
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));
vi.mock('@/utils/audio-context', async (original) => {
  const node = () => ({ connect() {}, disconnect() {}, gain: { value: 0 } });
  const ctx = { sampleRate: 48000, destination: {}, createGain: node, audioWorklet: { addModule: async () => {} } };
  return { ...(await original<object>()), getDevilboxAudioContext: () => ctx };
});

import { AutomationPlayer } from '@/engine/AutomationPlayer';
import { getManualOverrideManager } from '@/engine/ManualOverrideManager';
import { VL1FrontPanel } from '@/components/instruments/hardware/VL1FrontPanel';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { VL1SynthEngine } from '../VL1Synth';

interface Processor { voice: { phaseInc: number }; port: { postMessage(m: unknown): void }; handleMessage(e: { data: unknown }): void }
let processor: Processor;
let frames: FrameRequestCallback[] = [];
const runFrames = () => { const run = frames; frames = []; run.forEach((f) => f(0)); };

beforeEach(async () => {
  let made!: new (o: object) => Processor;
  vi.stubGlobal('sampleRate', 48000);
  vi.stubGlobal('currentTime', 0);
  vi.stubGlobal('AudioWorkletProcessor', class { port = { postMessage() {} }; });
  vi.stubGlobal('registerProcessor', (_: string, c: typeof made) => { made = c; });
  vi.stubGlobal('AudioWorkletNode', class {
    port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (m: unknown) => processor.handleMessage({ data: m }) };
    constructor() {
      processor = new made({ processorOptions: { sampleRate: 48000 } });
      queueMicrotask(() => this.port.onmessage?.({ data: { type: 'ready' } }));
    }
    connect() {}
    disconnect() {}
  });
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
  (0, eval)(inlineWorkletImports(readFileSync('public/vl1/VL1.worklet.js', 'utf8'), 'vl1'));
  const synth = new VL1SynthEngine();
  await synth.ensureInitialized();
  now.synth = synth;
  useInstrumentStore.setState({
    instruments: [{ id: 1, name: 'x', type: 'synth', synthType: 'VL1', volume: -12, pan: 0, effects: [], vl1: { tune: 0.5 } } as unknown as InstrumentConfig],
    currentInstrumentId: 1,
  });
});
/** A knob just moved by hand holds off its lane for a while: not into the next test. */
afterEach(() => { getManualOverrideManager().clearAll(); cleanup(); vi.unstubAllGlobals(); });

/** Cents from the pitch of an untouched engine, of a note started now. */
function cents(): number {
  const play = () => { (now.synth as VL1SynthEngine).triggerAttack(440); return processor.voice.phaseInc; };
  const normal = 440 * 2 * (32 / 48000); // the middle octave of a wave of 32 steps, both 16 times oversampled
  return Math.round(1200 * Math.log2(play() / normal));
}

it('an untouched engine plays normal pitch', () => { expect(cents()).toBe(0); });

it.each([[0, -100], [0.25, -50], [0.5, 0], [1, 100]])('a controller at %s', (turn, expected) => {
  routeParameterToEngine('vl1.tune', turn, 1);
  runFrames();
  expect(cents()).toBe(expected);
});

it.each([[0, -100], [0.75, 50], [1, 100]])('an automation lane at %s, and the stored Tune again on stop', (value, expected) => {
  const player = new AutomationPlayer();
  player.setAutomationData({ p: { 0: { 'vl1.tune': {
    id: 'l', patternId: 'p', channelIndex: 0, parameter: 'vl1.tune', mode: 'curve', interpolation: 'linear', enabled: true, points: [{ row: 0, value }],
  } } } });
  player.setPattern({ id: 'p', length: 1, channels: [{ instrumentId: 1, rows: [{ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }] }] } as unknown as Pattern);
  player.processPatternRow(0);
  expect(cents()).toBe(expected);
  player.releaseLanes();
  expect(cents()).toBe(0);
});

it('the slide reaches both ends, and a double click brings normal pitch back', () => {
  const view = render(<VL1FrontPanel parameters={{ tune: 0.5 }} onParamChange={(key, value) => now.synth!.applyConfig({ [key]: value })} />);
  const slide = view.getByRole('slider', { name: 'Tune' });
  fireEvent.keyDown(slide, { key: 'Home' });
  expect(cents()).toBe(-100);
  fireEvent.keyDown(slide, { key: 'End' });
  expect(cents()).toBe(100);
  fireEvent.doubleClick(slide);
  expect(cents()).toBe(0);
});
