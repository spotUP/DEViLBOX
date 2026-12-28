/**
 * The Pro-One became a package (2026-12-28). songSavedBeforeThePackage.json was written by the commit before that
 * (78d60f360): a saved song with three Pro-One instruments, lanes, a macro and a modulator, and what the app made of
 * it. Today's app must make the same of it: the stored settings, the knob page, the catalogue entry, the instances per
 * channel, every message to the worklet, and the samples the worklet renders from those messages.
 *
 * Write it again only from that commit: WRITE_PROONE_FIXTURE=1 npx vitest run <this file>.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { installRealWebAudio, realDelay } from '@/test/audio/realWebAudio';
import { startWorklet } from '@/engine/__tests__/workletHarness';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const FIXTURE = resolve(__dirname, 'songSavedBeforeThePackage.json');
const WRITE = process.env.WRITE_PROONE_FIXTURE === '1';
const TYPE = 'LemusProOne' as SynthType;
const LANES = ['lemus.cutoff', 'lemus.osca_octave', 'lemus.pitch_wheel'];

type Message = Record<string, unknown> & { type: string };
type Song = { instruments: InstrumentConfig[] } & Record<string, unknown>;
interface Fixture { song: Song; expected: Record<string, unknown> }

vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));

/** What the page sent each worklet, in the order the worklets were made */
const nodes: Message[][] = [];
/** Fields that differ from run to run or carry the engine files */
const plain = ({ type, note, velocity, values, index, value, state, machine }: Message) =>
  JSON.parse(JSON.stringify({ type, note, velocity, values, index, value, state, machine })) as Message;

beforeAll(async () => {
  installRealWebAudio();
  const g = globalThis as unknown as { AudioWorklet: { prototype: { addModule(url: string): Promise<void> } }; AudioWorkletNode: unknown; GainNode: typeof GainNode; fetch: unknown };
  g.AudioWorklet.prototype.addModule = async () => {};
  class RecordingNode extends g.GainNode {
    port: { onmessage: ((e: { data: Message }) => void) | null; postMessage(m: Message): void };
    parameters = new Map();
    constructor(context: BaseAudioContext, name: string) {
      super(context);
      const sent: Message[] = [];
      if (name === 'lemus-processor') nodes.push(sent);
      this.port = { onmessage: null, postMessage: (m) => {
        sent.push(plain(m));
        if (m.type === 'init') queueMicrotask(() => this.port.onmessage?.({ data: { type: 'ready' } }));
      } };
    }
  }
  g.AudioWorkletNode = RecordingNode;
  g.fetch = async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(1), text: async () => '' });
  for (const level of ['log', 'warn', 'info', 'debug'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  await import('@/engine/registry/builtin');
  await import('@/engine/registry/sdk');
}, 240_000);

/** The song, made with the app's own store actions */
async function makeSong(): Promise<Song> {
  const { useInstrumentStore } = await import('@stores/useInstrumentStore');
  const { addModulator, setMacroValue, setModulationRoute } = await import('@stores/instrumentModulators');
  const { useAutomationStore } = await import('@stores/useAutomationStore');
  const { useTrackerStore } = await import('@stores/useTrackerStore');
  const { snapshotSong } = await import('@/lib/song/snapshotSong');
  const { savedSongToJson } = await import('@/lib/song/savedSong');
  const { LEMUS_MACHINES, lemusPresetValues } = await import(/* @vite-ignore */ '@/engine/lemus' + '/lemusMachines');
  const machine = LEMUS_MACHINES.LemusProOne;
  const store = useInstrumentStore.getState();
  const id = store.createInstrument({ name: 'Sync line', type: 'synth', synthType: TYPE });
  const params = lemusPresetValues(machine, machine.presets[2]);
  store.updateInstrument(id, { lemus: { params, state: RECORDED }, volume: -9 });
  store.createInstrument({ name: 'Untouched', type: 'synth', synthType: TYPE }); // no settings stored
  const short = store.createInstrument({ name: 'Older table', type: 'synth', synthType: TYPE });
  store.updateInstrument(short, { lemus: { params: [3, 2, 1] } });
  const lfo = addModulator(id, 'lfo')!;
  setModulationRoute(id, lfo, 'lemus.cutoff', 0.3);
  setModulationRoute(id, 'macro1', 'lemus.resonance', -0.5);
  setMacroValue(id, 'macro1', 0.7);
  const { patterns, setCell } = useTrackerStore.getState();
  setCell(0, 0, { note: 37, instrument: id });
  setCell(1, 4, { note: 49, instrument: id });
  for (const lane of LANES) for (const [row, value] of [[0, 0.2], [16, 0.9]]) useAutomationStore.getState().recordPoint(patterns[0].id, 0, lane, row, value);
  return JSON.parse(savedSongToJson(snapshotSong())) as Song;
}

/** The memory of a machine that recorded C D# G into sequence 1 */
let RECORDED: number[] = [];
async function record(): Promise<number[]> {
  const { proc, send } = await startWorklet('lemus', 'Lemus', undefined, 'proone');
  const { LEMUS_MACHINES } = await import(/* @vite-ignore */ '@/engine/lemus' + '/lemusMachines');
  await send({ type: 'setParams', values: LEMUS_MACHINES.LemusProOne.params.map((p: { key: string; def: number }) => ({ seq: 0, record: 1 } as Record<string, number>)[p.key] ?? p.def) });
  const blocks = (n: number) => { for (let i = 0; i < n; i++) proc.process([[]], [[new Float32Array(128), new Float32Array(128)]]); };
  for (const note of [48, 51, 55]) { await send({ type: 'noteOn', note, velocity: 100 }); blocks(40); await send({ type: 'noteOff', note }); blocks(40); }
  return (proc as unknown as { readState(): number[] }).readState();
}

/** The samples the real worklet makes of the messages, a tenth of a second after each */
async function samples(messages: Message[]): Promise<{ sha256: string; peak: number }> {
  const seeded = vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const { proc, send } = await startWorklet('lemus', 'Lemus', undefined, 'proone');
  seeded.mockRestore();
  const hash = createHash('sha256');
  let peak = 0;
  for (const message of messages.filter((m) => m.type !== 'init')) {
    await send(message);
    for (let b = 0; b < 38; b++) {
      const out = [new Float32Array(128), new Float32Array(128)];
      proc.process([[]], [out]);
      for (const v of out[0]) peak = Math.max(peak, Math.abs(v));
      hash.update(new Uint8Array(out[0].buffer));
      hash.update(new Uint8Array(out[1].buffer));
    }
  }
  return { sha256: hash.digest('hex'), peak };
}

/** What the app makes of the saved song */
async function read(song: Song): Promise<Record<string, unknown>> {
  const { savedSongToApply } = await import('@/lib/song/savedSong');
  const { instrumentToSave } = await import('@/lib/song/snapshotSong');
  const { useInstrumentStore } = await import('@stores/useInstrumentStore');
  const { getToneEngine } = await import('@/engine/ToneEngine');
  const { routeParameterToEngine } = await import('@/midi/performance/parameterRouter');
  const { getNKSParametersForSynth } = await import('@/midi/performance/synthParameterMaps');
  const { SYNTH_TYPE_TO_NKS } = await import('@/midi/performance/nksTaxonomy');
  const { SYNTH_CATEGORIES, getSynthInfo } = await import('@constants/synthCategories');
  const { getSynthHelp } = await import('@constants/synthHelp');
  const { getNormalizedVolume } = await import('@/engine/factories/volumeNormalization');

  const applied = savedSongToApply(structuredClone(song) as never);
  const { instruments } = applied;
  const lanes = applied.extras?.automation?.map((c) => [c.parameter, c.points.map((p) => [p.row, p.value])]);
  const settings = instruments.map((i) => JSON.parse(JSON.stringify(instrumentToSave(i))));
  useInstrumentStore.setState({ instruments, currentInstrumentId: instruments[0].id });

  const engine = getToneEngine();
  // No device runs here, and the context says 'running' only some of the time: a key must never be dropped for that
  vi.spyOn(engine as unknown as { isContextActuallyRunning(): boolean }, 'isContextActuallyRunning').mockReturnValue(true);
  type Voice = { output: GainNode; ensureInitialized(): Promise<void> };
  const live = () => useInstrumentStore.getState().instruments;
  const mine = live().filter((i) => i.synthType === TYPE);
  nodes.length = 0;
  const instances: Record<string, number[]> = {};
  const gains: number[] = [];
  for (const instrument of mine) {
    const made: Voice[] = [];
    instances[instrument.name] = [0, 1, 100, 101, undefined].map((channel) => {
      const voice = engine.getInstrument(instrument.id, instrument, channel) as unknown as Voice;
      if (!made.includes(voice)) { made.push(voice); gains.push(Math.round(voice.output.gain.value * 1e5) / 1e5); }
      return made.indexOf(voice);
    });
    for (const voice of made) await voice.ensureInitialized();
  }
  await realDelay(20);

  const first = mine[0];
  engine.triggerNoteAttack(first.id, 'C3', 0, 0.8, first, undefined, false, false, 0);
  engine.triggerNoteRelease(first.id, 'C3', 0, first, 0);
  engine.triggerPolyNoteAttack(first.id, 'E3', 1, first);
  engine.triggerPolyNoteAttack(first.id, 'G3', 1, first);
  engine.triggerPolyNoteRelease(first.id, 'E3', first);
  // a lane, a MIDI knob and a preset move the running voices, and none is built again
  for (const lane of LANES) { routeParameterToEngine(lane, 0.75, first.id); await realDelay(60); }
  useInstrumentStore.getState().updateInstrument(mine[1].id, { lemus: { params: [...(mine[0].lemus?.params ?? [])] } });
  await realDelay(60);
  engine.triggerNoteAttack(first.id, 'D3', 0, 0.8, live()[0], undefined, false, false, 1);
  const messages = nodes.map((m) => [...m]);

  const rendered = [];
  for (const sent of messages) rendered.push(await samples(sent)); // one at a time: each takes its seed from Math.random
  return {
    settings, lanes,
    knobPage: getNKSParametersForSynth(TYPE), nks: SYNTH_TYPE_TO_NKS[TYPE],
    info: getSynthInfo(TYPE), help: getSynthHelp(TYPE),
    browser: SYNTH_CATEGORIES.filter((c) => c.synths.some((s) => s.type === TYPE)).map((c) => [c.id, c.synths.map((s) => s.type)]),
    level: getNormalizedVolume(TYPE, -12), instances, gains,
    storedAfterTheKnobs: live().map((i) => i.lemus ?? null),
    messages, samples: rendered,
  };
}

describe('a song with the Pro-One, saved before it was a package', () => {
  it('opens, plays and saves as it did', async () => {
    if (WRITE) {
      RECORDED = await record();
      const song = await makeSong();
      writeFileSync(FIXTURE, `${JSON.stringify({ song, expected: await read(song) })}\n`);
      return; // the voices are made now: a second reading would find them instead of making them
    }
    expect(existsSync(FIXTURE)).toBe(true);
    const { song, expected } = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Fixture;
    const now = JSON.parse(JSON.stringify(await read(song))) as Record<string, unknown>;
    for (const key of Object.keys(expected)) expect(now[key], key).toEqual(expected[key]);
    // the song itself is not a silent one, and holds the settings under their old keys
    expect((expected.samples as Array<{ peak: number }>)[0].peak).toBeGreaterThan(0.05);
    expect(song.instruments.find((i) => i.name === 'Sync line')?.lemus?.state?.length).toBeGreaterThan(4);
  }, 240_000);
});
