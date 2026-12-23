/**
 * LucasArts AdLib (.laa): every grid row next to the register writes of the real player (the shipped AdPlug WASM) in the
 * same player update, as loaded and after an edit of each kind. The whole corpus (284 songs) was run the same way once;
 * these are the ordinary and the odd ones.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { TrackerCell } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseModuleToSong } from '../../parseModuleToSong';
import { adplugModuleForPlay, exportLucasArts } from '@/lib/export/CmfExporter';
import { selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { restoreFromStoredBytes } from '@/lib/song/restoreFromStoredBytes';
import { cmfEffectToString, CMF_FX } from '../cmfEffectGlyphs';
import { LUCAS_FORMAT_ID, lucasGrid, lucasNotesNotPlayed } from '../lucasGrid';
import { editOnce, effectEdit, noteStarts, ROOT } from './cmfAdPlugTicks';
import { compareLucasWithAdPlug } from './lucasAdPlugTicks';

const DIR = path.join(ROOT, 'public/data/songs/ad-lib/LucasArts/Michael Land');
const SONGS: Array<[file: string, odd: string]> = [
  ["dott - dwayne's room.laa", 'plain'],
  ['indy 3 - creepy.laa', 'the older file type with eight sounds'],
  ['dott - chron-o-john station4.laa', 'notes cut by others and notes below the chip'],
  ['coop-Peter McConnell/indy 4 - inner ring of atlantis - god machine8.laa', 'program changes'],
  ['coop-Peter McConnell/monkey island 2 - part i the largo embargo.laa', 'a channel without a sound'],
  ['coop-Peter McConnell/indy 4 - atlantis - middle ring (top view)1.laa', 'notes above the chip'],
  ['coop-Peter McConnell/monkey island 2 - big tree1.laa', 'two notes on one voice in one update'],
  ['coop-Peter McConnell/indy 4 - monte carlo - in front of hotel3.laa', 'velocity 0 note offs'],
];
const PLAIN = SONGS[0][0];
const read = (f: string) => new Uint8Array(readFileSync(path.join(DIR, f)));
const load = (f: string) => parseModuleToSong(new File([read(f)], path.basename(f))) as Promise<TrackerSong>;

const EDITS: Record<string, (c: TrackerCell) => TrackerCell | null> = {
  note: (c) => (c.note > 0 && c.note < 95 ? { ...c, note: c.note + 1 } : null),
  clear: (c) => (c.note > 0 && c.note < 97 ? { ...c, note: 0, instrument: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 } : null),
  instrument: (c) => (c.instrument ? { ...c, instrument: c.instrument === 1 ? 2 : 1 } : null),
  velocity: (c) => effectEdit(c, [CMF_FX.velocity], (v) => (v > 64 ? 20 : 127)),
  volume: (c) => effectEdit(c, [CMF_FX.channelVolume], (v) => (v > 64 ? 20 : 127)),
};

afterEach(() => setGridBaseline(null));

describe('LucasArts AdLib: the grid is what the player plays', () => {
  it.each(SONGS)('%s (%s): every update as loaded', async (file) => {
    const bytes = read(file);
    const res = await compareLucasWithAdPlug(bytes, lucasGrid(bytes, file)!);
    expect(res.wrong).toEqual([]);
    expect(res.notes).toBeGreaterThan(20);
  }, 60_000);

  it('every update after a note, clear, instrument, velocity and volume edit, through the exporter', async () => {
    const made: Record<string, number> = {};
    for (const [file] of SONGS) for (const [kind, change] of Object.entries(EDITS)) {
      const song = await load(file);
      setGridBaseline(baselineOf(song.patterns));
      if (!editOnce(song, change)) continue;
      const out = await exportLucasArts(song);
      const label = `${kind} in ${file}`;
      expect(out.warnings, label).toEqual([]);
      expect(Buffer.compare(out.data, read(file)), label).not.toBe(0);
      const grid = lucasGrid(out.data, file)!;
      expect((await compareLucasWithAdPlug(out.data, grid)).wrong, label).toEqual([]);
      // The edited grid shows the notes and sounds the saved file plays, and the next play gets that file.
      // A saved song numbers its sounds anew when an edit removed one, so the registers are compared.
      const loaded = lucasGrid(read(file), file)!.sounds;
      expect(noteStarts(grid, (i) => grid.sounds[i - 1].join()), label).toEqual(noteStarts(song, (i) => loaded[i - 1].join()));
      expect(Buffer.compare(new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!)), out.data), label).toBe(0);
      made[kind] = (made[kind] ?? 0) + 1;
    }
    expect(Object.keys(made).sort()).toEqual(Object.keys(EDITS).sort());
    expect(made.note).toBe(SONGS.length);
  }, 120_000);
});

describe('LucasArts AdLib: loading, saving and refusals', () => {
  it('opens with its own grid and saves unedited byte-identical', async () => {
    for (const [file] of SONGS) {
      const song = await load(file);
      expect(song.uadePatternLayout?.formatId, file).toBe(LUCAS_FORMAT_ID);
      expect(song.adplugTicksPerRow).toBe(1);
      expect(selectNativeExporter(song)?.id, file).not.toBe('adPlug');
      expect(song.instruments.every((i) => i.name === ''), file).toBe(true);
      setGridBaseline(baselineOf(song.patterns));
      expect(adplugModuleForPlay(song, song.adplugFileData!)).toBe(song.adplugFileData);
      const out = await exportLucasArts(song);
      expect(Buffer.compare(out.data, read(file)), file).toBe(0);
      expect(out.warnings, file).toEqual([]);
    }
  }, 60_000);

  it('gets its layout back from a saved session, with the edited cell kept', async () => {
    const song = await load(PLAIN);
    const patterns = structuredClone(song.patterns), baseline = baselineOf(patterns);
    const cell = patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).find((c) => c.note > 0 && c.note < 95)!;
    cell.note++;
    const restored = await restoreFromStoredBytes({
      patterns, instruments: song.instruments, order: song.songPositions, bpm: song.initialBPM, speed: song.initialSpeed,
      metadata: { name: song.name }, originalModuleData: null,
      engine: { adplugFileData: song.adplugFileData, adplugFileName: song.adplugFileName, adplugTicksPerRow: 1 },
    } as unknown as Parameters<typeof restoreFromStoredBytes>[0], baseline);
    expect(restored.reason).toBeUndefined();
    expect((restored.song.engine as unknown as TrackerSong).uadePatternLayout?.formatId).toBe(LUCAS_FORMAT_ID);
    const loaded = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows));
    expect(restored.song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((c, i) => c.note !== loaded[i].note)).toHaveLength(1);
  });

  it('refuses what the stream has no bytes for, with the reason', async () => {
    const song = await load(PLAIN);
    const refusal = (pattern: number, row: number, channel: number, cell: TrackerCell) => song.uadePatternLayout!.effectPatches!(pattern, row, channel, cell).refusal;
    const cells = song.patterns.flatMap((p, pi) => p.channels.flatMap((c, ci) => c.rows.map((cell, r) => ({ pi, r, ci, cell }))));
    const empty = cells.find((c) => !c.cell.note && !c.cell.effTyp)!, note = cells.find((c) => c.cell.note > 0 && c.cell.note < 97)!;
    const on = (cell: TrackerCell) => refusal(note.pi, note.r, note.ci, { ...note.cell, ...cell });
    expect(refusal(empty.pi, empty.r, empty.ci, { ...empty.cell, note: 49 })).toMatch(/stores no byte/);
    expect(on({ ...note.cell, instrument: 200 })).toBe('the song has no instrument 200');
    expect(on({ ...note.cell, note: 97 })).toMatch(/ends where its note off is stored/);
    expect(on({ ...note.cell, note: 1 })).toMatch(/no pitch for this note/);
    expect(on({ ...note.cell, eff: 0 })).toMatch(/velocity 0 is a note off/);
    expect(on({ ...note.cell, eff: 0x80 })).toBe('this value goes from 00 to 7F');
    expect(on(note.cell)).toBeNull();

    setGridBaseline(baselineOf(song.patterns));
    song.patterns[empty.pi].channels[empty.ci].rows[empty.r] = { ...empty.cell, note: 49 };
    const out = await exportLucasArts(song);
    expect(out.warnings).toHaveLength(1);
    expect(out.warnings[0]).toMatch(/^LucasArts AdLib voice .*stores no byte/);
    expect(Buffer.compare(out.data, read(PLAIN))).toBe(0);
  });

  it('names a note the player would not play as the grid shows', () => {
    const bytes = read(PLAIN), grid = lucasGrid(bytes, PLAIN)!;
    expect(lucasNotesNotPlayed(bytes, bytes, grid.patterns)).toEqual([]);
    const patterns = structuredClone(grid.patterns);
    patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).find((c) => c.note > 0 && c.note < 95)!.note++;
    expect(lucasNotesNotPlayed(bytes, bytes, patterns)).toHaveLength(1);
  });

  it('shows the channel volume with a letter of its own', () => {
    expect(cmfEffectToString(CMF_FX.channelVolume, 0x7f)).toBe('L7F');
  });
});
