/**
 * Face The Music has no order list: a song edited in the order list saves, and plays, its measures in the edited order.
 * Before, the export wrote the loaded order without a word and the playing engine never got the edit.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { assertLiveSwap, importSong } from './helpers/liveSwapCheck';
import { encodeFtmEventStream, ftmMaxMeasures } from '@engine/uade/encoders/FaceTheMusicEncoder';
import { EMPTY_CELL } from '@/types';
import type { Pattern } from '@/types/tracker';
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
  const replayer: object = new Proxy({}, { get: (_t, k) => (k === 'getSong' ? () => (globalThis as { __liveSong?: () => unknown }).__liveSong?.() ?? null : () => undefined) });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});
vi.mock('@/engine/facethemusic/FaceTheMusicEngine', () => ({
  FaceTheMusicEngine: {
    hasInstance: () => !!(globalThis as { __liveEngine?: unknown }).__liveEngine,
    getInstance: () => (globalThis as { __liveEngine?: unknown }).__liveEngine,
  },
}));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

const FILE = 'public/data/songs/face-the-music/rock.ftm';
const WORKLET = { dir: 'facethemusic', name: 'FaceTheMusic', factory: 'createFaceTheMusic' };
const start = (moduleData: ArrayBuffer) => [{ type: 'loadModule', moduleData }, { type: 'play' }];
const cells = (patterns: readonly Pattern[], order: readonly number[]) => order.map((p) => patterns[p].channels.map((c) =>
  c.rows.map((r) => `${r.note ?? 0}.${r.instrument ?? 0}.${r.volume ?? 0}.${r.effTyp ?? 0}.${r.eff ?? 0}`).join(' ')));

async function openSong(engine: 'native' | 'nuade') {
  const { useSettingsStore } = await import('@/stores/useSettingsStore');
  useSettingsStore.getState().setFormatEngine('faceTheMusic', engine);
  await importSong(FILE);
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
  const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
  const saveAndOpen = async () => {
    const out = (await exportNativeSong(null, {}))!;
    const bytes = new Uint8Array(out.data);
    return { bytes, warnings: out.warnings ?? [], song: await parseModuleToSong(new File([bytes], 'rock.ftm'), 0) };
  };
  return { store: useTrackerStore, saveAndOpen };
}

describe('Face The Music: an edited order list', { timeout: 300_000 }, () => {
  beforeEach(() => vi.clearAllMocks());

  for (const engine of ['native', 'nuade'] as const) it(`is saved, and the next Play loads it (${engine})`, async () => {
    const { store, saveAndOpen } = await openSong(engine);
    const { patterns, patternOrder: loaded } = store.getState();
    expect((await saveAndOpen()).bytes, 'the unedited song saves as the file').toEqual(new Uint8Array(readFileSync(FILE)));
    const edited = [loaded[2], loaded[0], ...loaded.slice(3), loaded[2], loaded[1]];
    store.getState().setPatternOrder(edited);
    const { bytes, song } = await saveAndOpen();
    expect(cells(song.patterns, song.songPositions)).toEqual(cells(patterns, edited));

    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    const { editedModuleForPlay } = await import('@/engine/replayer/editedModuleForPlay');
    const played = await editedModuleForPlay(liveTrackerSong(), playingDescriptor(liveTrackerSong())!);
    expect(played && new Uint8Array(played)).toEqual(bytes);
  });

  // The other formats whose export carries the order list: the edit did not count as one for Play, nor reach the engine.
  for (const file of [
    'game-music-creator', 'soundfx', 'quadra-composer', 'jamcracker', 'tcb-tracker', 'images-music-system', 'sawteeth',
  ]) it(`the same edit reaches the playing engine or the next Play: ${file}`, async () => {
    const { LAYOUT_FIXTURES, NAMED_EXPORTERS } = await import('@/lib/export/__tests__/exporterFixtures.map');
    const path = [...Object.values(LAYOUT_FIXTURES), ...NAMED_EXPORTERS.map((n) => n.fixture)].find((f) => f?.includes(`/songs/${file}/`))!;
    await importSong(path);
    const { useTrackerStore } = await import('@/stores/useTrackerStore');
    const { useTransportStore } = await import('@/stores/useTransportStore');
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    const { editedModuleForPlay } = await import('@/engine/replayer/editedModuleForPlay');
    const desc = playingDescriptor(liveTrackerSong())!;
    const Engine = desc.staticRef ?? await desc.dynamicResolver!();
    const swapModule = vi.fn();
    const hasOwn = 'swapModule' in (Engine as unknown as { prototype: object }).prototype;
    vi.spyOn(Engine!, 'hasInstance').mockReturnValue(true);
    vi.spyOn(Engine!, 'getInstance').mockReturnValue({ swapModule } as never);
    expect(await editedModuleForPlay(liveTrackerSong(), desc), 'as loaded: no edited module').toBeNull();

    useTransportStore.setState({ isPlaying: hasOwn });
    const { patternOrder } = useTrackerStore.getState();
    useTrackerStore.getState().setPatternOrder([patternOrder[0], ...patternOrder]);
    const played = await editedModuleForPlay(liveTrackerSong(), desc);
    expect(played, 'the next Play loads a module with the edit').not.toBeNull();
    if (hasOwn) {
      await vi.waitFor(() => expect(swapModule).toHaveBeenCalled(), 20_000);
      expect(new Uint8Array(swapModule.mock.calls[0][0])).toEqual(new Uint8Array(played!));
    }
    useTransportStore.setState({ isPlaying: false });
    vi.restoreAllMocks();
  });

  it('says which patterns a shorter order leaves out', async () => {
    const { store, saveAndOpen } = await openSong('native');
    const { patterns, patternOrder } = store.getState();
    store.getState().setPatternOrder(patternOrder.slice(0, -1));
    const { song, warnings } = await saveAndOpen();
    expect(song.songPositions.length).toBe(patterns.length - 1);
    expect(warnings.join()).toContain('only the patterns in the order list; 1 left out');
  });

  it('is heard while the song plays', async () => {
    const { store } = await openSong('native');
    const { useTransportStore } = await import('@/stores/useTransportStore');
    await assertLiveSwap(expect as never, {
      file: FILE, worklet: WORKLET, start, swapMessage: (moduleData) => ({ type: 'swapModule', moduleData }), route: 'grid-cell', pre: 60, post: 4000,
    }, [1, 2, 3].map((p) => ({ p, ch: 0, row: 0 })), ({ p }) => {
      useTransportStore.setState({ isPlaying: true }); // the song load of each try stops the transport
      store.getState().setPatternOrder(store.getState().patternOrder.filter((_, i) => i !== p));
    });
    const { liveEditRoute } = await import('@/engine/replayer/liveCellEdits');
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    expect(liveEditRoute(liveTrackerSong()).route, 'a note edit then goes as the module: pattern numbers are not measures any more').toBe('engine-swap');
    useTransportStore.setState({ isPlaying: false });
  });

  it('refuses an order longer than the replayer can count', async () => {
    const { store } = await openSong('native');
    const { notify } = await import('@/stores/useNotificationStore');
    const { patterns, patternOrder } = store.getState();
    const most = ftmMaxMeasures(patterns[0].length);
    store.getState().setPatternOrder(Array.from({ length: most + 1 }, () => 0));
    expect(store.getState().patternOrder).toEqual(patternOrder);
    expect(notify.warning).toHaveBeenCalledWith(expect.stringContaining(`at most ${most} positions`));
  });

  it('keeps a note in its row after more than 4095 empty rows, as the replayer counts it', () => {
    const rows = Array.from({ length: 4200 }, () => ({ ...EMPTY_CELL }));
    rows[0].note = 25; rows[0].instrument = 1;
    rows[4150].note = 27; rows[4150].instrument = 1;
    const stream = encodeFtmEventStream(rows, 0);
    // As ftm_handle_row reads it with default spacing 0: an Fxxx line skips xxx rows, any other line is an event of one row.
    let row = 0;
    const notes: number[] = [];
    for (let i = 0; i < stream.length; i += 2) {
      if (stream[i] >= 0xF0) { row += ((stream[i] & 15) << 8) | stream[i + 1]; continue; }
      if (stream[i + 1] & 0x3F) notes.push(row);
      row++;
    }
    expect(notes).toEqual([0, 4150]);
  });
});
