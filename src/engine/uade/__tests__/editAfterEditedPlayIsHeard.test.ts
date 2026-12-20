/**
 * Owner report 2026-12-20, AProSys cliffs.aps on UADE: an instrument edit made while the song plays was heard on the keys
 * but not in the song. Play after an earlier edit loads the edited module, while the live write compared chip RAM with the
 * opened file, did not find it and refused every edit. Followed here from the instrument store through the real UADEEngine
 * class into the real worklet and its WASM, to the audio.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })) }));
vi.mock('@engine/TrackerReplayer', async (orig) => {
  const replayer: object = new Proxy({}, { get: (_t, k) => (k === 'getSong' ? () => (globalThis as { __liveSong?: () => unknown }).__liveSong?.() : () => undefined) });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});

// First: loaded through UADEEngine, the store would close an import cycle and bind the unmocked replayer.
import '@/stores/useTrackerStore';
import { UADEEngine, uadeTransform } from '../UADEEngine';
import { writeEditedModuleLive } from '../liveModuleWrite';
import { INSTRUMENT_FIELDS, envelopeLevelField, readField } from '@/lib/import/formats/aProSysInstrument';
import { startWorklet, type WorkletProc } from '@/engine/__tests__/workletHarness';
import { importSong } from '@/engine/__tests__/helpers/liveSwapCheck';

const BLOCKS_PER_SECOND = 375;
/** The instrument the owner edited. */
const INSTRUMENT = 4;

/** The real engine class on the harness worklet: only the AudioWorkletNode between them is a stand-in. */
async function engineOnWorklet(): Promise<{ engine: UADEEngine; proc: WorkletProc }> {
  const { proc, send, posted } = await startWorklet('uade', 'UADE', uadeTransform);
  class Node {
    port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage: (m: { type: string }) => { if (m.type !== 'init') queue = queue.then(() => send(m)); },
    };
    connect(): void {}
  }
  let queue = Promise.resolve();
  vi.stubGlobal('AudioWorkletNode', Node);
  const gain = { setValueAtTime: () => {} };
  const engine = Object.assign(Object.create(UADEEngine.prototype) as object, {
    _initPromise: Promise.resolve(), audioContext: { sampleRate: 48000 }, output: { gain }, loadedModule: null,
    _readMemoryPending: new Map(), _readMemoryNextId: 0, _writeMemoryPending: new Map(), _writeMemoryNextId: 0,
    _positionCallbacks: new Set(), _channelCallbacks: new Set(), _songEndCallbacks: new Set(), _liveTickCallbacks: new Set(), _liveTickSnapshots: [],
  }) as unknown as UADEEngine;
  (engine as unknown as { createNode(): void }).createNode();
  const node = (engine as unknown as { workletNode: Node }).workletNode;
  posted.push = (...m) => { m.forEach((data) => node.port.onmessage?.({ data })); return 0; };
  return { engine, proc };
}

function render(proc: WorkletProc, seconds: number): number[] {
  const out = [[new Float32Array(128), new Float32Array(128)]];
  const left: number[] = [];
  for (let i = 0; i < seconds * BLOCKS_PER_SECOND; i++) { proc.process([], out); left.push(...out[0]![0]!); }
  return left;
}

describe('an instrument edit while an already edited song plays', () => {
  it('reaches the playing song', async () => {
    await importSong('public/data/songs/aprosys/Petter A. Urkedal/cliffs.aps');
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const { useTransportStore } = await import('@/stores/useTransportStore');
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    const { engineLoadArgs } = await import('@/engine/replayer/NativeEngineRouting');
    const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');

    const { engine, proc } = await engineOnWorklet();
    const control = await engineOnWorklet();
    vi.spyOn(UADEEngine, 'getInstance').mockReturnValue(engine);
    vi.spyOn(UADEEngine, 'hasInstance').mockReturnValue(true);
    const play = async (e: UADEEngine) => {
      const song = liveTrackerSong();
      const { data, args } = await engineLoadArgs(song, playingDescriptor(song)!, false);
      await e.loadTune(data, ...(args as []));
      e.play();
      await e.readMemory(0, 1); // the messages before it are taken
    };
    const exported = async () => new Uint8Array((await exportNativeSong(liveTrackerSong()))!.data as Uint8Array);
    const inChipRam = async () => {
      const b = await engine.readMemory(0x100, 4);
      return engine.readMemory(((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0, (await exported()).length);
    };
    const edit = (offset: number, value: number) => {
      const inst = useInstrumentStore.getState().instruments.find((i) => i.id === INSTRUMENT)!;
      const record = inst.aProSys!.record.map((b, n) => (n === offset ? value : b));
      useInstrumentStore.getState().updateInstrument(INSTRUMENT, { aProSys: { ...inst.aProSys!, record } });
    };
    const warn = vi.spyOn(console, 'warn');

    expect(playingDescriptor(liveTrackerSong())?.key).toBe('UADEEditable');
    edit(0x15, 0x30); // base volume, song stopped
    expect(await exported(), 'Play loads other bytes than the opened file').not.toEqual(new Uint8Array(liveTrackerSong().uadeEditableFileData!));
    await play(engine);
    await play(control.engine);
    expect(await inChipRam(), 'Play loads the edited module').toEqual(await exported());
    expect(render(proc, 2)).toEqual(render(control.proc, 2));

    useTransportStore.setState({ isPlaying: true });
    // The owner's edit: the speed and a level of the first envelope.
    const { aProSys } = useInstrumentStore.getState().instruments.find((i) => i.id === INSTRUMENT)!;
    const first = INSTRUMENT_FIELDS.envelopes[0]!;
    const level = envelopeLevelField(readField(aProSys!.record, 0, first.start)).bit / 8;
    const envelopes = aProSys!.envelopes.map((b, n) => (n === level ? b ^ 0x40 : b));
    useInstrumentStore.getState().updateInstrument(INSTRUMENT, { aProSys: { ...aProSys!, envelopes } });
    edit(0x10, aProSys!.record[0x10]! + 3);
    await vi.waitFor(async () => expect(await inChipRam()).toEqual(await exported()), { timeout: 10_000, interval: 200 });
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('[liveModuleEdits]'))).toEqual([]);
    const [edited, plain] = [render(proc, 20), render(control.proc, 20)];
    const changed = edited.filter((v, i) => v !== plain[i]).length;
    expect(changed, 'the edit is heard in the song').toBeGreaterThan(0);

    // Stop and play again without a load: the worklet reloads the module, the live edit has to be written again.
    engine.stop();
    engine.play();
    await writeEditedModuleLive(liveTrackerSong(), await exported(), engine);
    expect(await inChipRam()).toEqual(await exported());
    useTransportStore.setState({ isPlaying: false });
  }, 240_000);
});
