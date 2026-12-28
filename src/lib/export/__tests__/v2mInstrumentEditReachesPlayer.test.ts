/**
 * An instrument edit in an opened .v2m, with no edit in the grid, was neither played nor saved: Play loaded the opened file
 * and the export gave its bytes back.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@engine/TrackerReplayer', async (orig) => {
  const replayer: object = new Proxy({}, { get: (_t, k) => (k === 'getSong' ? () => (globalThis as { __liveSong?: () => unknown }).__liveSong?.() ?? null : () => undefined) });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});

import '@/stores/useTrackerStore';
import { parseV2M, upgradeGlobals, upgradePatch } from '@/lib/import/V2MParser';
import { loadV2MFile } from '@/lib/song/songBranches';
import { liveTrackerSong } from '@/lib/song/liveSong';
import { playingDescriptor } from '@/engine/replayer/liveCellEdits';
import { editedModuleForPlay } from '@/engine/replayer/editedModuleForPlay';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { useInstrumentStore } from '@/stores/useInstrumentStore';

const file = new Uint8Array(readFileSync('public/data/songs/v2/gamma projection.v2m'));

/** The song with its patches in the present layout, as a new V2 writes them: only those can be written back. */
function presentLayout(): Uint8Array<ArrayBuffer> {
  const v2m = parseV2M(file.slice().buffer);
  const patches = v2m.patches.map((p) => upgradePatch(p, v2m.version));
  const sizes = new Uint32Array(patches.length + 1);
  sizes[1] = 4 * patches.length;
  for (let i = 1; i < patches.length; i++) sizes[i + 1] = sizes[i] + patches[i - 1].length;
  sizes[0] = sizes[patches.length] + patches[patches.length - 1].length;
  return Uint8Array.from([
    ...file.subarray(0, v2m.channelsEnd), 23, 0, 0, 0, ...upgradeGlobals(v2m.globals, v2m.version), ...new Uint8Array(sizes.buffer), ...patches.flatMap((p) => [...p]), 0, 0, 0, 0,
  ]);
}

const source = presentLayout();
const instrument = () => useInstrumentStore.getState().instruments.find((i) => i.id === 3)!;
const played = async () => {
  const song = liveTrackerSong();
  return editedModuleForPlay(song, playingDescriptor(song)!);
};
const patchesOf = (data: ArrayBuffer | Uint8Array) => parseV2M(new Uint8Array(data as Uint8Array).slice().buffer).patches.map(String);

beforeEach(async () => {
  useInstrumentStore.getState().loadInstruments([]);
  expect((await loadV2MFile(new File([source], 'song.v2m'))).success).toBe(true);
  (globalThis as { __liveSong?: () => unknown }).__liveSong = () => liveTrackerSong();
  await vi.waitFor(() => expect(instrument()?.v2).toBeDefined());
});

describe('an instrument edit in a .v2m', () => {
  it.each(['updateInstrument', 'updateInstrumentRealtime'] as const)('%s is played next and is in the exported file', async (update) => {
    expect(await played()).toBeNull();
    expect((await exportNativeSong(null, {}))!.data).toEqual(source);

    const v2 = instrument().v2!;
    useInstrumentStore.getState()[update](3, { v2: { ...v2, voice: { ...v2.voice, panning: 5 - 64 } } });
    await vi.waitFor(() => expect(instrument().v2!.voice!.panning).toBe(5 - 64));

    const want = parseV2M(source.slice().buffer).patches;
    want[2][0] = 5;
    expect(patchesOf((await played())!)).toEqual(want.map(String));
    expect(patchesOf((await exportNativeSong(null, {}))!.data)).toEqual(want.map(String));
  });
});
