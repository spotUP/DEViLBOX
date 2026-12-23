/**
 * Owner 2026-12-23: an instrument's effects were heard from the keyboard and not in the song. In a Furnace song the
 * instrument plays on the chip and on its shadow (furnace_dispatch_set_iso_mask) at once; the instrument of the note a
 * channel plays decides which of the two is heard. Real mixer store, slot manager, engine, worklet and WASM on real songs.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';

vi.mock('@/engine/factories/EffectFactory', () => ({
  createEffect: vi.fn(async () => ({ input: {}, output: {}, connect() {}, disconnect() {}, dispose() {} })),
}));
vi.mock('@/engine/tone/connectAudio', () => ({ connectAudio: vi.fn() }));
vi.mock('@/engine/tone/EffectParameterEngine', async (orig) => ({ ...(await orig<object>()), setEffectWet: vi.fn(), applyEffectParametersDiff: vi.fn() }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({
  masterEffectsInput: 'master', rebuildMasterEffects: async () => undefined, setChannelStripDestination: () => undefined, rebuildInstrumentEffects: async () => undefined }) }));

import type { TrackerSong } from '@engine/TrackerReplayer';
import { getChannelRoutedEffectsManager, setPlayingIsolationEngine } from '@/engine/tone/ChannelRoutedEffects';
import { rebuildWasmEffectsNow } from '@/stores/useMixerStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { parseFurnaceFile } from '@/lib/import/parsers/FurnaceToSong';
import { installFurnaceFileOpsWasm } from '@/lib/import/__tests__/furnaceFileOpsWasmHarness';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs, type WorkletProc } from '../../__tests__/workletHarness';
import { FurnaceDispatchEngine } from '../FurnaceDispatchEngine';

const SONGS = [
  'public/data/songs/deflemask/DevEd/7_grand_cop.dmf',              // Game Boy
  'public/data/songs/furnace/genesis/Equinox Intro.fur',            // FM + PSG
  'public/data/songs/furnace/multichip/double-dragon-stage1.fur',   // several chips
];
const SECOND = 375; // quanta
const ISOLATION = new Set(['addIsolation', 'removeIsolation', 'updateIsolationMask']);

type Message = Record<string, unknown>;
type Proc = WorkletProc & { port: { postMessage(m: Message): void }; wasm: { seqGetChanIns(channel: number): number } };

const gain = () => ({ gain: { value: 1, setTargetAtTime() {}, setValueAtTime() {}, cancelScheduledValues() {} }, connect() {}, disconnect() {} });
const context = { createGain: gain, currentTime: 0, sampleRate: 48000 };
const fx = { id: 'echo', category: 'tonejs', type: 'FeedbackDelay', enabled: true, wet: 45, parameters: { time: 375 } };

beforeAll(() => {
  installFurnaceFileOpsWasm();
  loadSharedWorkletScripts();
  // The worklet runs here, not in an audio context, so there is no module to add.
  (FurnaceDispatchEngine as unknown as { cache: { loadedContexts: Set<object> } }).cache.loadedContexts.add(context);
});
afterEach(() => {
  FurnaceDispatchEngine.getInstance().seqStop();
  setPlayingIsolationEngine(null);
  getChannelRoutedEffectsManager()?.teardown();
});

/** The song in the engine, whose worklet is `played`; `plain` gets every message but the isolation slots. */
async function open(path: string, opts: object = {}) {
  const song = await parseFurnaceFile(songBuffer(path), path.split('/').pop()!);
  const [played, plain] = [await startWorklet('furnace-dispatch', 'FurnaceDispatch'), await startWorklet('furnace-dispatch', 'FurnaceDispatch')];
  const engine = FurnaceDispatchEngine.getInstance();
  const posted: Message[] = [];
  let at = { position: -1, row: -1 };
  (played.proc as Proc).port.postMessage = (m) => {
    if (m.type === 'seqPosition') at = { position: m.order as number, row: m.row as number };
    (engine as unknown as { handleWorkletMessage(m: Message): void }).handleWorkletMessage(m);
  };
  Object.assign(engine, {
    initialized: true, chips: new Map(), _chipCreatedPromises: new Map(), _nativeCtx: context,
    workletNode: { context, connect() {}, disconnect() {}, numberOfOutputs: 37, port: { onmessage: null, postMessage: (m: Message) => {
      posted.push(m);
      void played.send(m);
      if (!ISOLATION.has(m.type as string)) void plain.send(m);
    } } },
  });
  useFormatStore.setState({ furnaceNative: song.furnaceNative ?? null });
  useTrackerStore.setState({ patterns: song.patterns });
  setEffects(song);
  await rebuildWasmEffectsNow();
  const { started } = await engine.startWithCoordinator({ dispatchEnginePosition() {} } as never, {
    song, synthBus: null, isStillCurrent: () => true, initialSongPos: 0, initialPattPos: 0, ...opts });
  expect(started).toBe(true);
  setPlayingIsolationEngine(engine as never);
  await new Promise((r) => setTimeout(r, 150));
  posted.length = 0;
  return { song, engine, posted, played: played.proc as Proc, plain: plain.proc as Proc, at: () => at };
}
type Open = Awaited<ReturnType<typeof open>>;

function setEffects(song: TrackerSong, ...ids: number[]): void {
  useInstrumentStore.setState({ instruments: song.instruments.map((i) => ({ ...i, effects: ids.includes(i.id) ? [fx] : [] })) as never });
}

/** The cells of the song from position 0 on, by how often an instrument plays there. */
function mostUsed(song: TrackerSong): number[] {
  const uses = new Map<number, number>();
  for (const p of song.songPositions.slice(0, 4)) for (const ch of song.patterns[p]!.channels) for (const cell of ch.rows) {
    if (cell.note >= 1 && cell.note <= 96 && cell.instrument) uses.set(cell.instrument, (uses.get(cell.instrument) ?? 0) + 1);
  }
  return [...uses].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/** Root mean square of the plain song, of what the slot and the main mix carry, and of (slots + mix - plain). */
function render(o: Open, quanta: number) {
  let plain = 0, slot = 0, mix = 0, error = 0, worst = 0;
  for (let q = 0; q < quanta; q++) {
    const got = stereoOutputs(37), want = stereoOutputs(37);
    o.played.process([], got);
    o.plain.process([], want);
    for (let side = 0; side < 2; side++) for (let i = 0; i < 128; i++) {
      let slots = 0;
      for (let s = 1; s <= 4; s++) slots += got[s]![side]![i]!;
      const e = slots + got[0]![side]![i]! - want[0]![side]![i]!;
      plain += want[0]![side]![i]! ** 2; slot += slots ** 2; mix += got[0]![side]![i]! ** 2; error += e ** 2;
      worst = Math.max(worst, Math.abs(e));
    }
  }
  const rms = (v: number) => Math.sqrt(v / (quanta * 256));
  return { plain: rms(plain), slot: rms(slot), mix: rms(mix), error: rms(error), worst };
}

const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

/** What the main mix and the slots play, per side. */
function record(o: Open, quanta: number) {
  const mix = [new Float32Array(quanta * 128), new Float32Array(quanta * 128)];
  const slot = [new Float32Array(quanta * 128), new Float32Array(quanta * 128)];
  for (let q = 0; q < quanta; q++) {
    const got = stereoOutputs(37);
    o.played.process([], got);
    for (const side of [0, 1]) for (let i = 0; i < 128; i++) {
      mix[side]![q * 128 + i] = got[0]![side]![i]!;
      for (let s = 1; s <= 4; s++) slot[side]![q * 128 + i]! += got[s]![side]![i]!;
    }
  }
  return { mix, slot };
}

describe.each(SONGS)('effects of an instrument in %s', (path) => {
  it('the instrument the sequencer reports on a channel is the one in the grid', async () => {
    const o = await open(path);
    const slotOf = new Map(o.song.instruments.map((inst, i) => [inst.id, inst.furnace?.furnaceIndex ?? i]));
    const used = new Set<number>();
    let notes = 0, matches = 0;
    let shown = o.at(), sounding: number[] = [];
    for (let q = 0; q < 30 * SECOND; q++) {
      o.played.process([], stereoOutputs(37));
      const now = o.at();
      if ((now.position !== shown.position || now.row !== shown.row) && shown.position >= 0) {
        o.song.patterns[o.song.songPositions[shown.position]!]?.channels.forEach((ch, c) => {
          const cell = ch.rows[shown.row];
          if (!cell || cell.note < 1 || cell.note > 96 || !cell.instrument) return;
          notes++;
          used.add(cell.instrument);
          if (slotOf.get(cell.instrument) === sounding[c]) matches++;
        });
      }
      shown = now;
      sounding = o.song.patterns[0]!.channels.map((_ch, c) => o.played.wasm.seqGetChanIns(c));
    }
    expect(notes).toBeGreaterThan(100);
    expect(used.size).toBeGreaterThan(1);
    expect(matches / notes).toBeGreaterThan(0.98);
  }, 120000);

  it('take that instrument out of the mix and through its chain, and nothing is lost', async () => {
    // The most used instrument may be a faint hi-hat, which says little: go on to one that is clearly heard.
    let heard = false;
    for (const id of mostUsed((await open(path)).song).slice(0, 5)) {
      const o = await open(path);
      setEffects(o.song, id);
      await rebuildWasmEffectsNow();
      const index = o.song.instruments.findIndex((i) => i.id === id);
      expect(o.posted.filter((m) => m.type === 'addIsolation')).toEqual([
        { type: 'addIsolation', slotIndex: 0, channelMask: -1, only: [o.song.instruments[index]!.furnace?.furnaceIndex ?? index] }]);
      const r = render(o, 12 * SECOND);
      expect(r.slot).toBeGreaterThan(0);
      expect(r.mix, 'the other instruments stay in the main mix').toBeGreaterThan(r.plain * 0.05);
      expect(r.error).toBeLessThan(r.plain * 0.02);
      heard = r.slot > r.plain * 0.05;
      if (heard) break;
    }
    expect(heard, 'an instrument clearly heard in its slot').toBe(true);
  }, 240000);

  it('leave a song without effects as it was', async () => {
    const o = await open(path);
    await rebuildWasmEffectsNow();
    expect(o.posted.filter((m) => m.type === 'addIsolation')).toEqual([]);
    expect(render(o, 4 * SECOND)).toMatchObject({ slot: 0, worst: 0 });
  }, 120000);

  // A chip that joins mid-song has its oscillators at another point of their cycle, so its samples differ while it sounds
  // the same. What it must share with a slot there from the start is the level on each side, and the main mix exactly.
  it('come while the song plays, on the instrument, volume and panning each channel already has', async () => {
    const id = mostUsed((await open(path)).song)[0]!;
    const levels = async (from: number) => {
      const o = await open(path);
      record(o, from * SECOND);
      setEffects(o.song, id);
      await rebuildWasmEffectsNow();
      record(o, (10 - from) * SECOND); // the notes that sounded when the slot was made end here
      return record(o, 8 * SECOND);
    };
    const whole = await levels(0), late = await levels(6);
    for (const side of [0, 1]) {
      expect(rms(whole.slot[side]!)).toBeGreaterThan(0);
      expect(rms(late.slot[side]!) / rms(whole.slot[side]!), `level on side ${side}`).toBeCloseTo(1, 1);
      expect(rms(late.mix[side]!.map((v, k) => v - whole.mix[side]![k]!)), `main mix on side ${side}`).toBeLessThan(rms(whole.mix[side]!) * 0.001);
    }
  }, 240000);
});

it('a composed song, whose sequencer numbers the instruments its own way, plans no instrument slots', async () => {
  const o = await open(SONGS[0]!, { ins2Uploads: [] });
  expect(o.engine.supportsInstrumentSlots()).toBe(false);
}, 60000);

function isolate(o: Open, channel: number): void {
  const { workletNode } = o.engine as unknown as { workletNode: { port: { postMessage(m: Message): void } } };
  workletNode.port.postMessage({ type: 'addIsolation', slotIndex: 0, channelMask: 1 << channel });
}

it('a note held since before the effect came is still heard', async () => {
  const o = await open(SONGS[1]!);
  render(o, 6 * SECOND);
  isolate(o, 7); // a pad struck at 4.3 s, gliding to its next notes
  const r = render(o, 10 * SECOND);
  expect(r.plain).toBeGreaterThan(0);
  expect(r.error).toBeLessThan(r.plain * 0.02);
}, 120000);

it('effects on one operator of an extended FM channel take the whole channel, whose operators are one signal', async () => {
  const o = await open(SONGS[1]!);
  isolate(o, 3);
  const r = render(o, 6 * SECOND);
  expect(r.slot).toBeGreaterThan(r.plain * 0.05);
  expect(r.error).toBeLessThan(r.plain * 0.02);
}, 120000);
