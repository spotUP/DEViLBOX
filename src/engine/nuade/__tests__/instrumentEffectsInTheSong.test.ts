/**
 * Owner 2026-12-23: an instrument's effects were heard from the keyboard and not in the song on whole-song engines.
 * Real mixer store, slot manager, NuadeEngine, worklet and WASM on a real song: the audio of the instrument leaves the
 * main mix and arrives on the slot its chain is on, frame by frame as the player's own state says who sounds.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';

vi.mock('@/engine/factories/EffectFactory', () => ({
  createEffect: vi.fn(async () => ({ input: {}, output: {}, connect() {}, disconnect() {}, dispose() {} })),
}));
vi.mock('@/engine/tone/connectAudio', () => ({ connectAudio: vi.fn() }));
vi.mock('@/engine/tone/EffectParameterEngine', async (orig) => ({ ...(await orig<object>()), setEffectWet: vi.fn(), applyEffectParametersDiff: vi.fn() }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({
  masterEffectsInput: 'master', rebuildMasterEffects: async () => undefined, setChannelStripDestination: () => undefined, rebuildInstrumentEffects: async () => undefined }) }));

import { getChannelRoutedEffectsManager, setPlayingIsolationEngine } from '@/engine/tone/ChannelRoutedEffects';
import { rebuildWasmEffectsNow, useMixerStore } from '@/stores/useMixerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs, type WorkletProc } from '../../__tests__/workletHarness';
import { NuadeEngine } from '../NuadeEngine';
import { NuadeHeadless } from '../nuadeHeadless';

const SONG = 'public/data/songs/speedy-system/pauker_rap_2.ss';
const QUANTA = 3750; // 10 s
const OUTPUTS = 5;

type Worklet = Awaited<ReturnType<typeof startWorklet>>;
interface Truth { voices: Float32Array[]; pans: number[]; instruments: Int32Array[] }

/** Per quantum what the player itself sounds: each voice alone, and the player's instrument number of each frame. */
let truth: Truth[] = [];
/** The two most used instruments, as DEViLBOX ids (the player's number + 1). */
let lead = 0, other = 0;

beforeAll(async () => {
  loadSharedWorkletScripts();
  const nu = await NuadeHeadless.create(48000);
  nu.open(new Uint8Array(songBuffer(SONG)), 'pauker_rap_2.ss', 'speedysystem');
  nu.start(0);
  const heard = new Map<number, number>();
  for (let q = 0; q < QUANTA; q++) {
    const { voices } = nu.render(128, true);
    const instruments = voices.map(() => new Int32Array(128));
    for (let i = 0; i < 128; i++) {
      nu.snapshot(q * 128 + i)?.voices.forEach((v, c) => {
        instruments[c]![i] = v.instrument;
        if (Math.abs(voices[c]![i]!) > 0.001) heard.set(v.instrument, (heard.get(v.instrument) ?? 0) + 1);
      });
    }
    truth.push({ voices, pans: nu.pans(), instruments });
  }
  nu.close();
  const ranked = [...heard].sort((a, b) => b[1] - a[1]).map(([id]) => id + 1);
  [lead, other] = ranked as [number, number];
}, 120000);

const fx = (enabled = true) => ({ id: 'echo', category: 'tonejs', type: 'FeedbackDelay', enabled, wet: 45, parameters: { time: 375 } });
const setInstruments = (...withEffect: number[]) => useInstrumentStore.setState({
  instruments: Array.from({ length: 31 }, (_, i) => ({
    id: i + 1, name: `i${i + 1}`, type: 'sample', synthType: 'Sampler', effects: withEffect.includes(i + 1) ? [fx()] : [],
  })) as never,
});
const setInserts = (...effects: unknown[]) => useMixerStore.setState((s) => ({ channels: s.channels.map((c, i) => (i === 0 ? { ...c, insertEffects: effects as never } : c)) }));
const gain = () => ({ gain: { value: 1, setTargetAtTime() {}, setValueAtTime() {}, cancelScheduledValues() {} }, connect() {}, disconnect() {} });

let played: Worklet, plain: Worklet;
let posted: Record<string, unknown>[] = [];
let engine: NuadeEngine;

async function open(): Promise<Worklet> {
  const w = await startWorklet('nuade', 'Nuade');
  await w.send({ type: 'loadModule', bytes: songBuffer(SONG), playerId: 'speedysystem', fileName: 'pauker_rap_2.ss', subsong: undefined, companions: [] });
  await w.send({ type: 'play' });
  return w;
}

beforeEach(async () => {
  setPlayingIsolationEngine(null);
  getChannelRoutedEffectsManager()?.teardown();
  setInserts();
  setInstruments();
  useTrackerStore.setState({ patterns: [{ id: 'p', name: 'p', length: 1,
    channels: Array.from({ length: 4 }, () => ({ rows: [{ note: 49, instrument: lead }, { note: 49, instrument: other }] })) }] as never });
  played = await open();
  plain = await open();
  posted = [];
  engine = Object.create(NuadeEngine.prototype) as NuadeEngine;
  Object.assign(engine, {
    _nodeReady: true, _slotMasks: [0, 0, 0, 0], _slotInstruments: [], _loaded: { playerId: 'speedysystem' }, onSongRow: null,
    audioContext: { createGain: gain, currentTime: 0, sampleRate: 48000 },
    context: { createGain: gain, currentTime: 0, sampleRate: 48000 },
    workletNode: { context: { createGain: gain, currentTime: 0, sampleRate: 48000 }, connect() {}, disconnect() {},
      port: { postMessage: (m: Record<string, unknown>) => { posted.push(m); void played.send(m); } } },
  });
  setPlayingIsolationEngine(engine as never);
  await new Promise((r) => setTimeout(r, 120));
  posted = [];
});
afterEach(() => { setPlayingIsolationEngine(null); });

const slots = () => posted.filter((m) => m.type === 'addIsolation').map(({ type: _type, ...slot }) => slot);
const quantum = (w: { proc: WorkletProc }) => { const o = stereoOutputs(OUTPUTS); w.proc.process([], o); return o; };

interface Difference { mix: number; slot: number; carried: number; left: number }
/** Largest error over `quanta` from song quantum `from`: slot against the voices the player says play `ids`, and all outputs together against the plain song. */
function difference(from: number, quanta: number, ids: number[], slot = 1): Difference {
  const d: Difference = { mix: 0, slot: 0, carried: 0, left: 0 };
  for (let q = from; q < from + quanta; q++) {
    const got = quantum(played), want = quantum(plain), t = truth[q]!;
    for (let side = 0; side < 2; side++) {
      for (let i = 0; i < 128; i++) {
        let sum = 0, expected = 0;
        for (let o = 0; o < OUTPUTS; o++) sum += got[o]![side]![i]!;
        t.voices.forEach((v, c) => {
          const right = (t.pans[c]! + 1) / 2;
          if (ids.includes(t.instruments[c]![i]! + 1)) expected += v[i]! * (side ? right : 1 - right);
        });
        d.mix = Math.max(d.mix, Math.abs(sum - want[0]![side]![i]!));
        d.slot = Math.max(d.slot, Math.abs(got[slot]![side]![i]! - expected));
        d.carried = Math.max(d.carried, Math.abs(got[slot]![side]![i]!));
        d.left = Math.max(d.left, Math.abs(got[0]![side]![i]!));
      }
    }
  }
  return d;
}

const EXACT = 1e-5;

describe('effects of an instrument in a song nuade plays', () => {
  it('take that instrument, on every voice and from its first frame to its last, out of the mix and through its chain', async () => {
    setInstruments(lead);
    await rebuildWasmEffectsNow();
    expect(slots()).toEqual([{ slotIndex: 0, channelMask: -1, only: [lead - 1] }]);
    const d = difference(0, QUANTA, [lead]);
    expect(d.carried).toBeGreaterThan(0.01);
    expect(d.left, 'the other instruments stay in the main mix').toBeGreaterThan(0.01);
    expect(d.slot).toBeLessThan(EXACT);
    expect(d.mix).toBeLessThan(EXACT);
    const changes = truth.filter((t) => t.instruments.some((v) => v.some((id) => id !== v[0]))).length;
    expect(changes, 'instrument changes inside a quantum were part of this').toBeGreaterThan(5);
  }, 120000);

  it('leave a song without effects as it was, and ask the player nothing', async () => {
    await rebuildWasmEffectsNow();
    expect(slots()).toEqual([]);
    const ask = vi.spyOn(played.proc as never as { instrumentsAt(frame: number): Int32Array }, 'instrumentsAt');
    expect(difference(0, 400, [])).toMatchObject({ mix: 0, carried: 0 });
    expect(ask).not.toHaveBeenCalled();
  }, 120000);

  it('come and go while the song plays', async () => {
    difference(0, 400, []);
    setInstruments(lead);
    await rebuildWasmEffectsNow();
    const on = difference(400, 1500, [lead]);
    expect(on.carried).toBeGreaterThan(0.01);
    expect(on.slot).toBeLessThan(EXACT);
    setInstruments();
    await rebuildWasmEffectsNow();
    expect(posted.filter((m) => m.type === 'removeIsolation').map((m) => m.slotIndex)).toContain(0);
    expect(difference(1900, 400, [])).toMatchObject({ mix: 0, carried: 0 });
  }, 120000);

  it('go before the effects of the channel, with no note in two places', async () => {
    setInstruments(lead);
    setInserts({ ...fx(), id: 'insert' });
    await rebuildWasmEffectsNow();
    expect(slots()).toEqual([
      { slotIndex: 0, channelMask: 1, without: [lead - 1] },
      { slotIndex: 1, channelMask: ~1, only: [lead - 1] },
      { slotIndex: 2, channelMask: 1, only: [lead - 1] },
    ]);
    expect(difference(0, 2000, [lead]).mix).toBeLessThan(EXACT);
    expect(engine.isolatedMask, 'a row preview still renders every voice').toBe(0);
  }, 120000);

  it('keep their instruments when the slot moves to other voices', () => {
    engine.addIsolation(2, 1, { only: [lead] });
    engine.updateIsolationMask(2, 3);
    expect(slots().at(-1)).toEqual({ slotIndex: 2, channelMask: 3, only: [lead - 1] });
  });

  it('follow the instrument at another tempo of the tape', async () => {
    setInstruments(lead);
    await rebuildWasmEffectsNow();
    for (const w of [played, plain]) await w.send({ type: 'setRate', rate: 1.25 });
    let mix = 0, carried = 0;
    for (let q = 0; q < 2000; q++) {
      const got = quantum(played), want = quantum(plain);
      for (let i = 0; i < 128; i++) {
        mix = Math.max(mix, Math.abs(got[0]![0]![i]! + got[1]![0]![i]! - want[0]![0]![i]!));
        carried = Math.max(carried, Math.abs(got[1]![0]![i]!), Math.abs(got[1]![1]![i]!));
      }
    }
    expect(carried).toBeGreaterThan(0.01);
    expect(mix).toBeLessThan(EXACT);
  }, 120000);
});
