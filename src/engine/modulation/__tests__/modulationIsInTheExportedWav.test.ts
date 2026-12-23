/**
 * Export records the live synths, so a macro and an LFO must be in the file; a sound without them must not change by a
 * sample. A held Wobble Bass is rendered through the store, the runtime and the real synth, and read back from the WAV.
 * Not covered here: the capture tap on the master output, which node cannot run in real time.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { InstrumentConfig, WobbleBassConfig } from '@typedefs/instrument';

type Synth = { connect(to: unknown): void; triggerAttack(note: string, time: number, velocity: number): void };
const live = vi.hoisted(() => ({ synths: [] as unknown[], recording: null as unknown }));
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({ instancesOf: () => live.synths, getInstrumentSynthType: () => 'WobbleBass' }),
}));
vi.mock('@/lib/export/audioExport', async (original) => ({
  ...await original<typeof import('@/lib/export/audioExport')>(), captureLiveSong: () => Promise.resolve(live.recording),
}));

const SECONDS = 2;
let Tone: typeof import('tone');
let factory: typeof import('@/engine/factories/CommunitySynthFactory');
let store: typeof import('@/stores/useInstrumentStore')['useInstrumentStore'];
let modulators: typeof import('@/stores/instrumentModulators');
let exportAudio: typeof import('@/lib/export/audioExportService')['exportAudio'];
let bass: InstrumentConfig;

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  factory = await import('@/engine/factories/CommunitySynthFactory');
  store = (await import('@/stores/useInstrumentStore')).useInstrumentStore;
  modulators = await import('@/stores/instrumentModulators');
  exportAudio = (await import('@/lib/export/audioExportService')).exportAudio;
  const { modulationClock } = await import('../modulationState');
  modulationClock.now = () => Tone.getContext().currentTime;
  modulationClock.bpm = () => 120;
  const { DEFAULT_WOBBLE_BASS: d } = await import('@typedefs/instrument/defaults');
  // Nothing in the sound itself moves: what moves in the file came from the modulators.
  const wobbleBass: WobbleBassConfig = {
    ...d, osc2: { ...d.osc2, level: 0 }, sub: { ...d.sub, enabled: false }, unison: { ...d.unison, voices: 1 },
    filter: { ...d.filter, cutoff: 300, resonance: 0 }, filterEnvelope: { ...d.filterEnvelope, amount: 0 },
    wobbleLFO: { ...d.wobbleLFO, enabled: false, amount: 0 }, distortion: { ...d.distortion, enabled: false },
  };
  bass = { id: 1, name: 'Bass', type: 'synth', synthType: 'WobbleBass', effects: [], volume: 0, pan: 0, wobbleBass } as unknown as InstrumentConfig;
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
}, 300000);
afterAll(() => { vi.useRealTimers(); });

/** `setUp` runs while the synth is there and nothing was ever played, as an edit in the app does. */
async function exported(setUp?: () => void): Promise<Int16Array> {
  const recording = await Tone.Offline((ctx) => {
    const synth = factory.createWobbleBass(bass as never) as unknown as Synth;
    synth.connect(Tone.getDestination());
    live.synths = [synth];
    if (setUp) {
      store.setState({ instruments: [bass] });
      setUp();
    }
    synth.triggerAttack('A2', 0.05, 1);
    for (let at = 0.02; at < SECONDS; at += 0.02) ctx.setTimeout(() => {
      const outer = Tone.getContext();
      Tone.setContext(ctx);
      vi.advanceTimersByTime(20);
      Tone.setContext(outer);
    }, at);
  }, SECONDS, 2);
  live.synths = [];
  store.setState({ instruments: [] });
  live.recording = recording.get();
  const { blob } = await exportAudio({ format: 'wav', durationSec: SECONDS });
  const bytes = await blob!.arrayBuffer();
  const view = new DataView(bytes);
  for (let at = 12; at < bytes.byteLength; at += 8 + view.getUint32(at + 4, true)) {
    if (view.getUint32(at, false) === 0x64617461) return new Int16Array(bytes.slice(at + 8, at + 8 + view.getUint32(at + 4, true)));
  }
  throw new Error('no data chunk');
}

/** How bright the left channel is from 0.5 s on, per four whole waves of the 55 Hz note (a cut wave would swing by itself). */
function brightness(samples: Int16Array): number[] {
  const rate = samples.length / 2 / SECONDS;
  const size = Math.round((rate * 4) / 55);
  const out: number[] = [];
  for (let from = Math.floor(rate / 2); from + size < samples.length / 2; from += size) {
    let steps = 0;
    let level = 0;
    for (let i = from; i < from + size; i++) {
      steps += (samples[2 * i + 2] - samples[2 * i]) ** 2;
      level += samples[2 * i] ** 2;
    }
    out.push(steps / level);
  }
  return out.sort((a, b) => a - b);
}
const swing = (b: number[]): number => b[b.length - 1] / b[0];

it('has the macro and the LFO in the file, and leaves a sound without them alone', async () => {
  const CUTOFF = 'wobblebass.filter.cutoff';
  const turnMacro = () => {
    modulators.setModulationRoute(1, 'macro1', CUTOFF, 0.3);
    modulators.setMacroValue(1, 'macro1', 1);
  };
  const untouched = await exported();
  const plain = await exported(() => {});
  const macro = await exported(turnMacro);
  const both = await exported(() => {
    turnMacro();
    const lfo = modulators.addModulator(1, 'lfo')!;
    modulators.updateModulator(1, lfo, 'lfo', { shape: 'square', sync: '1/4' });
    modulators.setModulationRoute(1, lfo, CUTOFF, 0.2);
  });

  console.log('brightness', [plain, macro, both].map((s) => brightness(s).map((b) => +b.toFixed(5))));
  expect(untouched.some((v) => v !== 0)).toBe(true);
  expect(Buffer.from(plain.buffer).equals(Buffer.from(untouched.buffer))).toBe(true);
  expect(swing(brightness(plain))).toBeLessThan(1.3);
  expect(brightness(macro)[0]).toBeGreaterThan(brightness(plain).at(-1)! * 1.5);
  expect(swing(brightness(macro))).toBeLessThan(1.3);
  expect(swing(brightness(both))).toBeGreaterThan(1.5);
}, 240000);
