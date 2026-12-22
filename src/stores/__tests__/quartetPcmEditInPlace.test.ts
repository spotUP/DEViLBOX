/**
 * Quartet (Amiga, qpa.*): the grid edits in place through the store. Every row stores a word, so a note fits on an empty
 * row; what the word cannot hold keeps the old cell with one notice, and no accepted edit warns on export.
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import { parseQuartetFile } from '@/lib/import/formats/QuartetParser';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { useTrackerStore } from '../useTrackerStore';
import { useFormatStore } from '../useFormatStore';
import { notify } from '../useNotificationStore';

const DIR = 'public/data/songs/quartet/';
const file = (name: string) => new Uint8Array(readFileSync(DIR + name)).slice().buffer as ArrayBuffer;
let song: TrackerSong;
const warn = vi.spyOn(notify, 'warning');
const cellOf = (row: number): TrackerCell => useTrackerStore.getState().patterns[0].channels[0].rows[row];
const exported = () => exportNativeSong({ ...song, patterns: useTrackerStore.getState().patterns });

beforeEach(async () => {
  song = await parseQuartetFile(file('qpa.DemoMusic'), 'qpa.DemoMusic', undefined, new Map([['SMP.DemoMusic', file('SMP.DemoMusic')]]));
  expect(song.uadePatternLayout?.formatId).toBe('quartetPcm');
  useFormatStore.setState({ uadePatternLayout: song.uadePatternLayout!, uadeVariableLayout: null, uadeEditableFileData: song.uadeEditableFileData ?? null });
  useTrackerStore.setState({ patterns: song.patterns, currentPatternIndex: 0 });
  warn.mockClear();
});

describe('Quartet PCM edits in the grid', () => {
  it('writes a note, sample, volume and glide, also on an empty row, with no warning', async () => {
    const st = useTrackerStore.getState();
    const played = song.patterns[0].channels[0].rows.findIndex((c) => c.note > 0);
    const empty = song.patterns[0].channels[0].rows.findIndex((c, i) => i > played && !c.note && !c.effTyp);
    st.setCell(0, played, { note: 37, instrument: 3, volume: 0x30 });
    st.setCell(0, empty, { note: 39, instrument: 5 });
    st.setCell(0, empty + 1, { note: 0, instrument: 0, volume: 0, effTyp: 3 });
    expect(warn).not.toHaveBeenCalled();
    const out = await exported();
    expect(out!.warnings).toEqual([]);
    const back = (await parseQuartetFile(out!.data.slice().buffer as ArrayBuffer, 'qpa.DemoMusic')).patterns[0].channels[0].rows;
    expect(back[played]).toMatchObject({ note: 37, instrument: 3, volume: 0x30 });
    expect(back[empty]).toMatchObject({ note: 39, instrument: 5, volume: 0x50 });
    expect(back[empty + 1]).toMatchObject({ note: 0, effTyp: 3 });
  });

  it('the in-place writer and the exporter write the same bytes', async () => {
    setGridBaseline(baselineOf(song.patterns));
    const played = song.patterns[0].channels[0].rows.findIndex((c) => c.note > 0);
    useTrackerStore.getState().setCell(0, played, { note: 37, instrument: 3, volume: 0x30 });
    const patch = patchModuleByLayout(song.uadeEditableFileData!, song.uadePatternLayout!, useTrackerStore.getState().patterns);
    expect(patch.patched).toBeGreaterThan(0);
    expect(Buffer.from(patch.bytes).equals(Buffer.from((await exported())!.data))).toBe(true);
  });

  it.each<[string, Partial<TrackerCell>, RegExp]>([
    ['a note outside the period table', { note: 96 }, /no period/],
    ['a note off', { note: 97 }, /no period/],
    ['another effect', { effTyp: 4, eff: 0x11 }, /one effect/],
    ['a glide on a note', { effTyp: 3 }, /without a note/],
    ['a sample above 16', { instrument: 17 }, /samples 1 to 16/],
  ])('refuses %s and keeps the cell', (_what, update, why) => {
    const played = song.patterns[0].channels[0].rows.findIndex((c) => c.note > 0);
    const before = { ...cellOf(played) };
    useTrackerStore.getState().setCell(0, played, update);
    expect(cellOf(played)).toEqual(before);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(why);
  });
});
