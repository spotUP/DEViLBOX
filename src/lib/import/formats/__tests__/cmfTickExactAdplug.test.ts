/**
 * Creative Music File: every grid row next to the register writes of the real player (the shipped AdPlug WASM) in the same
 * player update, as loaded and after an edit of each kind. The whole corpus (459 songs) was run the same way once; these
 * are the ordinary and the odd ones.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { TrackerCell } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseModuleToSong } from '../../parseModuleToSong';
import { adplugModuleForPlay, exportCmf } from '@/lib/export/CmfExporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { restoreFromStoredBytes } from '@/lib/song/restoreFromStoredBytes';
import { liveEditRoute } from '@/engine/replayer/liveCellEdits';
import { CMF_FX } from '../cmfEffectGlyphs';
import { CMF_FORMAT_ID, cmfGrid, cmfNotesNotPlayed } from '../cmfGrid';
import { compareWithAdPlug, editOnce, effectEdit, noteStarts, ROOT } from './cmfAdPlugTicks';

const DIR = path.join(ROOT, 'public/data/songs/ad-lib/Creative Music File');
const SONGS: Array<[file: string, odd: string]> = [
  ['Dan Froelich/donka.cmf', 'plain'],
  ['Dan Froelich/bizzy.cmf', 'percussion'],
  ['Larry Tipton/drum blaster - caribean.cmf', 'version 1.0'],
  ['Dan Froelich/brix - sfile2.cmf', 'a note on for a note that sounds'],
  ['_unknown/travel gun - 01.cmf', 'pitch bend'],
  ['Alexandr Chistyakov/circus - 01.cmf', '8x note offs'],
  ['Alexandr Chistyakov/circus - 07.cmf', 'a channel without a program change'],
  ['Dan Froelich/jill of the jungle - dan.cmf', 'two notes on one voice in one update'],
];
const read = (f: string) => new Uint8Array(readFileSync(path.join(DIR, f)));
const load = (f: string) => parseModuleToSong(new File([read(f)], path.basename(f))) as Promise<TrackerSong>;

const EDITS: Record<string, (c: TrackerCell) => TrackerCell | null> = {
  note: (c) => (c.note > 0 && c.note < 95 ? { ...c, note: c.note + 1 } : null),
  clear: (c) => (c.note > 0 && c.note < 97 ? { ...c, note: 0, instrument: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 } : null),
  instrument: (c) => (c.instrument ? { ...c, instrument: c.instrument === 1 ? 2 : 1 } : null),
  velocity: (c) => effectEdit(c, [CMF_FX.velocity], (v) => (v > 64 ? 20 : 127)),
  pitch: (c) => effectEdit(c, [CMF_FX.bendHigh, CMF_FX.tuneUp, CMF_FX.tuneDown], (v) => v ^ 1),
};

afterEach(() => setGridBaseline(null));

describe('Creative Music File: the grid is what the player plays', () => {
  it.each(SONGS)('%s (%s): every update as loaded', async (file) => {
    const bytes = read(file);
    const res = await compareWithAdPlug(bytes, cmfGrid(bytes, file)!);
    expect(res.wrong).toEqual([]);
    expect(res.notes + res.drums).toBeGreaterThan(20);
  }, 60_000);

  it('every update after a note, clear, instrument, velocity and pitch edit, through the exporter', async () => {
    const made: Record<string, number> = {};
    for (const [file] of SONGS) for (const [kind, change] of Object.entries(EDITS)) {
      const song = await load(file);
      setGridBaseline(baselineOf(song.patterns));
      if (!editOnce(song, change)) continue;
      const out = await exportCmf(song);
      const label = `${kind} in ${file}`;
      expect(out.warnings, label).toEqual([]);
      expect(Buffer.compare(out.data, read(file)), label).not.toBe(0);
      const grid = cmfGrid(out.data, file)!;
      expect((await compareWithAdPlug(out.data, grid)).wrong, label).toEqual([]);
      // The edited grid shows the notes the saved file plays, and the next play gets that file.
      expect(noteStarts(grid), label).toEqual(noteStarts(song));
      expect(Buffer.compare(new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!)), out.data), label).toBe(0);
      made[kind] = (made[kind] ?? 0) + 1;
    }
    expect(Object.keys(made).sort()).toEqual(Object.keys(EDITS).sort());
    expect(made.note).toBe(SONGS.length);
  }, 120_000);
});

describe('Creative Music File: loading, saving and refusals', () => {
  it('opens with its own grid, played by AdPlug, and saves unedited byte-identical', async () => {
    for (const [file] of SONGS) {
      const song = await load(file);
      expect(song.uadePatternLayout?.formatId, file).toBe(CMF_FORMAT_ID);
      expect(song.uadeEditableFileData, file).toBeUndefined();
      expect(song.adplugTicksPerRow).toBe(1);
      expect(liveEditRoute(song).route).toBe('adplug-module');
      setGridBaseline(baselineOf(song.patterns));
      expect(adplugModuleForPlay(song, song.adplugFileData!)).toBe(song.adplugFileData);
      const out = await exportCmf(song);
      expect(Buffer.compare(out.data, read(file)), file).toBe(0);
      expect(out.warnings, file).toEqual([]);
    }
  }, 60_000);

  it('gets its layout back from a saved session, with the edited cell kept', async () => {
    const song = await load('Dan Froelich/donka.cmf');
    const patterns = structuredClone(song.patterns), baseline = baselineOf(patterns);
    const cell = patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).find((c) => c.note > 0 && c.note < 95)!;
    cell.note++;
    // A saved session holds the file and its name, never the layout (it has functions).
    const restored = await restoreFromStoredBytes({
      patterns, instruments: song.instruments, order: song.songPositions, bpm: song.initialBPM, speed: song.initialSpeed,
      metadata: { name: song.name }, originalModuleData: null,
      engine: { adplugFileData: song.adplugFileData, adplugFileName: song.adplugFileName, adplugTicksPerRow: 1 },
    } as unknown as Parameters<typeof restoreFromStoredBytes>[0], baseline);
    expect(restored.reason).toBeUndefined();
    const engine = restored.song.engine as unknown as TrackerSong;
    expect(engine.uadePatternLayout?.formatId).toBe(CMF_FORMAT_ID);
    const loaded = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows));
    expect(restored.song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((c, i) => c.note !== loaded[i].note)).toHaveLength(1);
  });

  it('refuses what the stream has no bytes for, with the reason', async () => {
    const song = await load('Dan Froelich/donka.cmf');
    const refusal = (pattern: number, row: number, channel: number, cell: TrackerCell) => song.uadePatternLayout!.effectPatches!(pattern, row, channel, cell).refusal;
    const cells = song.patterns.flatMap((p, pi) => p.channels.flatMap((c, ci) => c.rows.map((cell, r) => ({ pi, r, ci, cell }))));
    const empty = cells.find((c) => !c.cell.note && !c.cell.effTyp)!, note = cells.find((c) => c.cell.note > 0 && c.cell.note < 97 && c.cell.instrument)!;
    expect(refusal(empty.pi, empty.r, empty.ci, { ...empty.cell, note: 49 })).toMatch(/stores no byte/);
    expect(refusal(note.pi, note.r, note.ci, { ...note.cell, instrument: 200 })).toBe('the song has no instrument 200');
    expect(refusal(note.pi, note.r, note.ci, { ...note.cell, note: 97 })).toMatch(/ends where its note off is stored/);
    expect(refusal(note.pi, note.r, note.ci, { ...note.cell, volume: 0x20 })).toBe('the format has no volume column');
    expect(refusal(note.pi, note.r, note.ci, { ...note.cell })).toBeNull();

    setGridBaseline(baselineOf(song.patterns));
    song.patterns[empty.pi].channels[empty.ci].rows[empty.r] = { ...empty.cell, note: 49 };
    const out = await exportCmf(song);
    expect(out.warnings).toHaveLength(1);
    expect(out.warnings[0]).toMatch(/stores no byte/);
    expect(Buffer.compare(out.data, read('Dan Froelich/donka.cmf'))).toBe(0);
  });

  it('names a note the player would not play as the grid shows', () => {
    const bytes = read('Dan Froelich/donka.cmf'), grid = cmfGrid(bytes, 'donka.cmf')!;
    expect(cmfNotesNotPlayed(bytes, bytes, grid.patterns)).toEqual([]);
    const patterns = structuredClone(grid.patterns);
    const rows = patterns.flatMap((p) => p.channels.flatMap((c) => c.rows));
    rows.find((c) => c.note > 0 && c.note < 95)!.note++;
    expect(cmfNotesNotPlayed(bytes, bytes, patterns)).toHaveLength(1);
  });
});
