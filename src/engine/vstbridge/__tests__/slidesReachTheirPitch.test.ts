// @vitest-environment node
/**
 * Regression, bridge synths (Vital, Odin2, Surge, Tonewheel Organ, Melodica, Helm, Sorcer, OB-Xf):
 *  - a slide or arpeggio step beyond 2 semitones stopped at 2 (Vital: 48, Odin2: 12 for every step of 2 or more)
 *  - a slide stayed on the synth, so the next note of another channel or of the keyboard started bent
 *  - Surge sounded 2 semitones high after any wheel move or slide, also at rest
 *  - the sustain pedal and the mod wheel did not reach the engines that play them
 * The real VSTBridgeSynth drives the real worklet and the shipped wasm; the pitch is measured on the sound.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, disconnect: () => {} }) }),
  noteToMidi: (n: number) => n,
}));
/** The page side of the port: the test connects it to the worklet itself. */
vi.mock('../vstbridge-loader', () => ({ ensureVSTBridgeLoaded: () => new Promise(() => {}), createVSTBridgeNode: () => {} }));

import { inlineWorkletImports } from '@/engine/__tests__/workletHarness';
import { preprocessEmscriptenJS } from '@/engine/mame/mame-wasm-loader';
import { sendPitchWheel } from '@/engine/pitchWheel';
import { VSTBridgeSynth } from '../VSTBridgeSynth';
import { SYNTH_REGISTRY } from '../synth-registry';
import { setOdin2Selector } from '../odin2Preset';

const PUBLIC = resolve(__dirname, '../../../../public');
const RATE = 48000;
const FRAMES = 128;
const A4 = 69;
const hz = (note: number) => 440 * Math.pow(2, (note - 69) / 12);

/** Parameters that leave one steady tone, and the pitch note 69 has (Sorcer runs an octave below the note). */
const STEADY: Record<string, Record<number, number>> = {
  Sorcer: { 0: 0, 1: 0 }, Melodica: { 3: 0, 4: 0, 5: 0 }, TonewheelOrgan: { 0: 0, 1: 0, 12: 0, 14: 0 },
};
const ROOT: Record<string, number> = { Sorcer: 220 };
const ALL = ['Vital', 'Odin2', 'Surge', 'TonewheelOrgan', 'Melodica', 'Helm', 'Sorcer', 'OBXf'];

interface Proc {
  port: { postMessage(m: unknown): void; onmessage(e: { data: unknown }): Promise<void> };
  process(i: unknown[], o: Float32Array[][], p: object): boolean;
}

const g = globalThis as Record<string, unknown>;
afterEach(() => { delete g.currentTime; delete g.sampleRate; });

async function open(id: string) {
  const desc = SYNTH_REGISTRY.get(id)!;
  let frame = 0;
  Object.defineProperty(g, 'currentTime', { get: () => frame / RATE, configurable: true });
  g.sampleRate = RATE;
  let Processor!: new (o: object) => Proc;
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: () => {}, onmessage: null }; },
    registerProcessor: (_n: string, cls: typeof Processor) => { Processor = cls; },
  };
  const src = inlineWorkletImports(readFileSync(resolve(PUBLIC, 'vstbridge/VSTBridge.worklet.js'), 'utf8'), 'vstbridge');
  new Function(...Object.keys(scope), src)(...Object.values(scope));
  const proc = new Processor({ processorOptions: { ...desc } });
  let ready = '';
  const listeners = new Set<(e: { data: unknown }) => void>();
  proc.port.postMessage = (data) => {
    const m = data as { type: string; error?: string };
    if (m.type === 'ready' || m.type === 'error') ready = m.error ?? m.type;
    for (const l of [...listeners]) l({ data });
  };
  const dir = resolve(PUBLIC, desc.wasmDir);
  // The glue must take its worklet path, not the node one
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { ...versions, value: {} });
  try {
    await proc.port.onmessage({ data: {
      type: 'init',
      wasmBinary: readFileSync(resolve(dir, `${desc.wasmFile}.wasm`)),
      jsCode: preprocessEmscriptenJS(readFileSync(resolve(dir, `${desc.wasmFile}.js`), 'utf8'), '/'),
    } });
  } finally {
    Object.defineProperty(process, 'versions', versions);
  }
  expect(ready).toBe('ready');

  const synth = new VSTBridgeSynth(desc);
  const port = {
    postMessage: (data: unknown) => { void proc.port.onmessage({ data }); },
    addEventListener: (_t: string, l: (e: { data: unknown }) => void) => { listeners.add(l); },
    removeEventListener: (_t: string, l: (e: { data: unknown }) => void) => { listeners.delete(l); },
  };
  Object.assign(synth, { _worklet: { port }, _isReady: true });
  for (const [p, v] of Object.entries(STEADY[id] ?? {})) synth.setParameter(Number(p), v);

  const render = (seconds: number): Float32Array => {
    const blocks = Math.round(seconds * RATE / FRAMES);
    const out = new Float32Array(blocks * FRAMES);
    for (let b = 0; b < blocks; b++, frame += FRAMES) {
      proc.process([], [[out.subarray(b * FRAMES, (b + 1) * FRAMES), new Float32Array(FRAMES)]], {});
    }
    return out;
  };
  render(0.05);
  return { synth, render, root: ROOT[id] ?? 440 };
}

/** Pitch in cents from `root`: the strongest tone within 300 cents of `near`. An unmoved note has no partial there. */
function centsNear(x: Float32Array, root: number, near: number): number {
  const level = (cents: number): number => {
    const w = 2 * Math.PI * root * Math.pow(2, cents / 1200) / RATE;
    let re = 0, im = 0;
    for (let i = 0; i < x.length; i++) {
      const v = x[i] * (1 - Math.cos(2 * Math.PI * i / x.length));
      re += v * Math.cos(w * i);
      im += v * Math.sin(w * i);
    }
    return Math.hypot(re, im);
  };
  let best = 0, top = -1;
  const scan = (from: number, to: number, step: number) => {
    for (let c = from; c <= to; c += step) { const v = level(c); if (v > top) { top = v; best = c; } }
  };
  scan(near - 300, near + 300, 10);
  scan(best - 10, best + 10, 1);
  expect(top, 'the synth sounds').toBeGreaterThan(1);
  return best;
}

const report: string[] = [];
const close = (what: string, cents: number, want: number) => {
  report.push(`${what}: ${cents} (${want})`);
  if (process.env.SLIDE_REPORT) console.log(report.at(-1));
  expect(Math.abs(cents - want), `${what}: ${cents} cents, want ${want}`).toBeLessThanOrEqual(5);
};

describe.each(ALL)('%s', (id) => {
  it('reaches slides of 7 and 11 semitones, up and down, and returns', async () => {
    const { synth, render, root } = await open(id);
    synth.triggerAttack(A4, undefined, 0.8);
    render(0.2);
    for (const semitones of [2, 7, -7, 11, 0]) {
      synth.setFrequency(hz(A4 + semitones), 0, hz(A4));
      render(0.3);
      close(`${id} slide ${semitones}`, centsNear(render(0.3), root, semitones * 100), semitones * 100);
    }
  }, 120000);

  it('starts the next note at its own pitch after a slide was left behind', async () => {
    const { synth, render, root } = await open(id);
    synth.triggerAttack(A4 - 5, undefined, 0.8);
    render(0.2);
    synth.setFrequency(hz(A4 - 3));
    render(0.2);
    synth.triggerRelease();
    render(0.5);
    synth.triggerAttack(A4, undefined, 0.8);
    render(0.3);
    close(`${id} next note`, centsNear(render(0.3), root, 0), 0);
  }, 120000);

  it('keeps the hand wheel at 2 semitones, over a slide and the next note', async () => {
    const { synth, render, root } = await open(id);
    // Odin2's wheel follows the range of its patch, 12 semitones in the start patch
    if (id === 'Odin2') await setOdin2Selector(synth, 'misc', 'pitchbend_amount', 2).then(() => synth.setFullWheel(2));
    synth.triggerAttack(A4 - 5, undefined, 0.8);
    sendPitchWheel(synth, 1);
    render(0.2);
    synth.setFrequency(hz(A4 - 6));
    synth.triggerRelease();
    render(0.4);
    synth.triggerAttack(A4, undefined, 0.8);
    render(0.3);
    close(`${id} wheel up`, centsNear(render(0.3), root, 200), 200);
    sendPitchWheel(synth, -1);
    render(0.3);
    close(`${id} wheel down`, centsNear(render(0.3), root, -200), -200);
    sendPitchWheel(synth, 0);
    render(0.3);
    close(`${id} wheel at rest`, centsNear(render(0.3), root, 0), 0);
  }, 120000);
});

it('counts a slide from the note of its own channel on a shared synth', async () => {
  const { synth, render, root } = await open('TonewheelOrgan');
  synth.triggerAttack(A4, undefined, 0.8);
  synth.triggerAttack(A4 - 21, undefined, 0.01); // another channel plays after it
  synth.setFrequency(hz(A4 + 5), 0, hz(A4));
  render(0.3);
  close('two channels', centsNear(render(0.3), root, 500), 500);
}, 60000);

it('follows the range of the loaded patch', async () => {
  const { synth, render, root } = await open('Helm');
  synth.setParameter(4, 7);
  synth.triggerAttack(A4, undefined, 0.8);
  synth.setFrequency(hz(A4 + 5));
  render(0.3);
  close('Helm, range 7', centsNear(render(0.3), root, 500), 500);
}, 60000);

const rms = (x: Float32Array): number => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

describe('MIDI controllers the engine plays', () => {
  it('OB-Xf holds a released note while the sustain pedal is down', async () => {
    const { synth, render } = await open('OBXf');
    synth.midiController(64, 127);
    synth.triggerAttack(A4, undefined, 0.8);
    const held = rms(render(0.5));
    synth.triggerRelease(A4);
    render(1);
    expect(rms(render(0.3))).toBeGreaterThan(held * 0.3);
    synth.midiController(64, 0);
    render(1);
    expect(rms(render(0.3))).toBeLessThan(held * 0.05);
  }, 60000);

  it('passes on the mod wheel, and no knob bank controller', async () => {
    for (const [id, played] of [['OBXf', [1, 64]], ['Helm', [1]], ['Surge', []]] as const) {
      const { synth } = await open(id);
      const sent = vi.spyOn(synth, 'controlChange');
      for (const cc of [1, 64, 71, 74, 120, 123]) synth.midiController(cc, 100);
      expect(sent.mock.calls.map(([cc]) => cc)).toEqual(played);
    }
  }, 60000);
});
