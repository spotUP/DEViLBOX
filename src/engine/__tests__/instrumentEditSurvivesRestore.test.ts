/**
 * Play after a project restore used the loaded module: the instruments came back edited, but nothing said that they
 * differ from the module, so no edited module was built. And two SynTracker slots that share one block showed different
 * values after an edit of one of them, although the player reads one block.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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
const swapped = vi.hoisted(() => [] as Uint8Array[]);
vi.mock('@/engine/nuade/NuadeEngine', () => ({
  NuadeEngine: { hasInstance: () => true, getInstance: () => ({ swapModule: (b: ArrayBuffer) => { swapped.push(new Uint8Array(b)); } }) },
}));

// First, so the store binds the replayer stand-in above.
import '@/stores/useTrackerStore';
import { parseSynTrackerFile } from '@/lib/import/formats/SynTrackerParser';
import { exportSynTrackerFile } from '@/lib/export/SynTrackerExporter';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { applySavedProject, makeEmptyTestSnapshot } from '@hooks/useProjectPersistence';
import { snapshotSong } from '@/lib/song/snapshotSong';
import { instrumentIsEdited } from '@/lib/song/gridBaseline';
import { liveTrackerSong } from '@/lib/song/liveSong';
import { playingDescriptor } from '@/engine/replayer/liveCellEdits';
import { editedModuleForPlay } from '@/engine/replayer/editedModuleForPlay';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { setNuadeProbe } from '@/engine/nuade/nuadeProbe';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { importSong } from './helpers/liveSwapCheck';

const FILE = 'autumn melodies.synmod';
const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/syntracker', FILE)));
const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);
const instruments = () => useInstrumentStore.getState().instruments;

describe('SynTracker slots that share one block', () => {
  it('show the same new values at once and keep their own volume', async () => {
    const synths = parseSynTrackerFile(raw.slice().buffer as ArrayBuffer, FILE).instruments.filter((i) => i.synTracker);
    const [a, b] = [synths[0]!.id, synths[1]!.id];
    const shared = raw.slice();
    const record = (id: number) => 0x414 + (id - 1) * 16;
    shared.copyWithin(record(b), record(a), record(a) + 4); // the block's offset
    const song = parseSynTrackerFile(shared.slice().buffer as ArrayBuffer, FILE);
    useInstrumentStore.getState().loadInstruments(song.instruments);
    await vi.waitFor(() => expect(instruments().find((i) => i.id === b)?.synTracker).toBeDefined()); // the store loads them after the caller
    const of = (id: number) => instruments().find((i) => i.id === id)!.synTracker!;
    const volume = of(b).volume;
    useInstrumentStore.getState().updateInstrument(a, { synTracker: { ...of(a), volume: 11, morphSpeed: of(a).morphSpeed ^ 1 } });
    expect(of(b)).toEqual({ ...of(a), volume });
    const other = instruments().find((i) => i.synTracker && i.id !== a && i.id !== b);
    if (other) expect(other.synTracker).toEqual(song.instruments.find((i) => i.id === other.id)!.synTracker);
    const saved = parseSynTrackerFile(exportSynTrackerFile({ ...song, instruments: instruments() }).slice().buffer as ArrayBuffer, FILE);
    for (const id of [a, b]) expect(saved.instruments.find((i) => i.id === id)!.synTracker).toEqual(of(id));
  });
});

describe('Play after a project restore', () => {
  it('uses the edited instrument bytes', async () => {
    const nu = await NuadeHeadless.create();
    setNuadeProbe(async (id, bytes, name) => nu.probeWith(id, bytes, name));
    await importSong(`public/data/songs/syntracker/${FILE}`);
    const inst = instruments().find((i) => i.synTracker)!;
    useInstrumentStore.getState().updateInstrument(inst.id, { synTracker: { ...inst.synTracker!, morphSpeed: inst.synTracker!.morphSpeed ^ 1 } });
    const edited = new Uint8Array((await exportNativeSong(null, {}))!.data);
    expect(diffAt(edited, raw)).toHaveLength(1);
    const project = JSON.parse(JSON.stringify({ ...makeEmptyTestSnapshot(), ...snapshotSong() })) as Record<string, unknown>;

    const restore = async (saved: Record<string, unknown>) => {
      await importSong(`public/data/songs/syntracker/${FILE}`);
      expect(instrumentIsEdited()).toBe(false);
      expect(await applySavedProject(saved as never, { fromRecovery: true })).toBe(true);
      const song = liveTrackerSong();
      return editedModuleForPlay(song, playingDescriptor(song)!);
    };
    const played = await restore(project);
    expect(instrumentIsEdited()).toBe(true);
    expect(diffAt(new Uint8Array(played!), edited)).toEqual([]);

    // Without the saved mark the loaded module is played, which was the fault.
    const { instrumentsEdited: _mark, ...unmarked } = project;
    expect(await restore(unmarked)).toBeNull();
  }, 60_000);
});
