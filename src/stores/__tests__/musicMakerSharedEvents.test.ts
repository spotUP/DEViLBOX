/**
 * A Music Maker event that several places play was edited in one cell and the other cells kept the old value until reload.
 * Every place shows the edit at once, a second edit is not refused as "edited differently there", and undo takes all back.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

import { useTrackerStore } from '../useTrackerStore';
import { useFormatStore } from '../useFormatStore';
import { notify } from '../useNotificationStore';
import { importSong } from '@/engine/__tests__/helpers/liveSwapCheck';
import { liveTrackerSong } from '@/lib/song/liveSong';
import { editedMusicMakerIff } from '@/lib/export/MusicMakerExporter';
import { buildMusicMakerGrid, readMusicMakerIff, type MusicMakerGrid } from '@/lib/import/formats/MusicMakerParser';

interface Place { p: number; c: number; r: number }
const at = ({ p, c, r }: Place) => useTrackerStore.getState().patterns[p].channels[c].rows[r];
const patterns = () => useTrackerStore.getState().patterns;
/** note / instrument / volume / effect columns of every cell. */
const shown = (grid: MusicMakerGrid['patterns']) => grid.map((p) => p.channels.map((ch) => ch.rows.map((x) =>
  [x.note, x.instrument, x.volume, x.effTyp, x.eff, x.effTyp2, x.eff2, x.effTyp3 ?? 0, x.eff3 ?? 0].join())));
/** What a reload of the exported song shows. */
const reloaded = () => shown(buildMusicMakerGrid(readMusicMakerIff(editedMusicMakerIff(liveTrackerSong())).song).patterns);

async function open(file: string) {
  await importSong(file);
  const grid = buildMusicMakerGrid(readMusicMakerIff(useFormatStore.getState().musicMakerFileData!).song);
  const places = new Map<number, Place[]>();
  grid.sources.forEach((voices, p) => voices.forEach((rows, c) => rows.forEach((src, r) => {
    if (src?.note && !src.legato) places.set(src.at, [...(places.get(src.at) ?? []), { p, c, r }]);
  })));
  return { grid, shared: [...places.values()].filter((l) => l.length > 1 && at(l[0]).note > 2 && at(l[0]).note < 90) };
}

afterEach(() => { vi.restoreAllMocks(); });

describe.each(['public/data/songs/musicmaker-v8/house2.mm8', 'public/data/songs/music-maker-4v/easystyleofmsx.mm4'])('%s', (file) => {
  it('an edited event shows in every place that plays it, twice in a row, from any place, and undo restores all', async () => {
    const { shared } = await open(file);
    expect(shared.length).toBeGreaterThan(0);
    const places = shared[0], first = places[0], last = places.at(-1)!;
    const loaded = shown(patterns()), note = at(first).note;
    const warn = vi.spyOn(notify, 'warning');
    const { setCell } = useTrackerStore.getState();

    setCell(first.c, first.r, { note: note + 2 }, first.p);
    expect(places.map((x) => at(x).note)).toEqual(places.map(() => note + 2));
    expect(shown(patterns())).toEqual(reloaded());

    setCell(last.c, last.r, { note: note + 1 }, last.p);
    expect(warn).not.toHaveBeenCalled();
    expect(places.map((x) => at(x).note)).toEqual(places.map(() => note + 1));
    expect(shown(patterns())).toEqual(reloaded());

    useTrackerStore.getState().undoEdit();
    expect(places.map((x) => at(x).note)).toEqual(places.map(() => note + 2));
    useTrackerStore.getState().undoEdit();
    expect(shown(patterns())).toEqual(loaded);
  }, 60_000);

  it('a note typed on an empty row shows wherever the event before it plays', async () => {
    const { grid, shared } = await open(file);
    const gap = (x: Place) => ({ ...x, r: x.r + 1 });
    // The next row is inside the event in every place: empty, and the event is longer than one row.
    const places = shared.find((l) => l.every((x) => grid.sources[x.p][x.c].length > x.r + 1 && !grid.sources[x.p][x.c][x.r + 1]) && at(l[0]).instrument <= 15)!.map(gap);
    const warn = vi.spyOn(notify, 'warning');
    const { instrument, note, volume } = at({ ...places[0], r: places[0].r - 1 });

    useTrackerStore.getState().setCell(places[0].c, places[0].r, { note, instrument, volume }, places[0].p);
    expect(warn).not.toHaveBeenCalled();
    expect(places.map((x) => at(x).note)).toEqual(places.map(() => note));
    expect(shown(patterns())).toEqual(reloaded());
  }, 60_000);
});
