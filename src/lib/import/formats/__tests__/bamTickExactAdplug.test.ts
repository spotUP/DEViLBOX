/**
 * Bob's Adlib Music (.bam): every grid row next to the register writes of the real player (the shipped AdPlug WASM) in the
 * same player update, for every song in public/data/songs as loaded, and after an edit of each kind.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TrackerCell } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { noteValueToMidi } from '@/lib/tracker/noteValue';
import { adplugModuleForPlay, exportBam } from '@/lib/export/CmfExporter';
import { selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { liveEditRoute } from '@/engine/replayer/liveCellEdits';
import { restoreFromStoredBytes } from '@/lib/song/restoreFromStoredBytes';
import { parseModuleToSong } from '../../parseModuleToSong';
import { CMF_FX } from '../cmfEffectGlyphs';
import { joEffectsOf } from '../jesperOlsenCells';
import { BAM_FORMAT_ID, bamGrid, walkBam, type BamGrid } from '../bamGrid';
import { adplugUpdates, editOnce, noteStarts, ROOT } from './cmfAdPlugTicks';

const DIR = path.join(ROOT, "public/data/songs/ad-lib/Bob's AdLib Music");
const SONGS = readdirSync(DIR, { recursive: true }).map(String).filter((f) => f.endsWith('.bam')).sort();
const EDITED = SONGS.filter((_, i) => i % 4 === 0);
const PLAIN = SONGS.find((f) => f.endsWith('castle.bam'))!;
const REGISTERS = [0x20, 0x23, 0x40, 0x43, 0x60, 0x63, 0x80, 0x83, 0xe0, 0xe3];

const read = (f: string): Uint8Array => new Uint8Array(readFileSync(path.join(DIR, f)));
const gridOf = (f: string, bytes = read(f)): BamGrid => bamGrid(bytes, path.basename(f))!;
const load = (f: string): Promise<TrackerSong> => parseModuleToSong(new File([read(f).slice()], path.basename(f)), 0) as Promise<TrackerSong>;

/** What differs between the player's registers and the cells. It reads cells only, and the sounds they name. */
async function compare(f: string, bytes: Uint8Array, grid: BamGrid): Promise<{ notes: number; wrong: string[] }> {
  const rows = grid.patterns.flatMap((p) => Array.from({ length: p.length }, (_, r) => p.channels.map((c) => c.rows[r])));
  const ticks = await adplugUpdates(bytes, grid.stream.updates, path.basename(f));
  const regs = new Uint8Array(256), on = new Array<boolean>(9).fill(false), wrong: string[] = [];
  let notes = 0;
  if (rows[0].some((c) => c.note || c.instrument)) wrong.push('row 0 is not empty');
  // The song starts over in its last update, so that one holds more than its own events.
  for (let k = 1; k < grid.stream.updates; k++) {
    const keyed = new Map<number, number>(), defined = new Set<number>(), say = (text: string): void => { wrong.push(`update ${k}: ${text}`); };
    for (const [reg, v] of ticks[k - 1]) {
      regs[reg] = v;
      if (reg >= 0xb0 && reg <= 0xb8 && v & 0x20) keyed.set(reg - 0xb0, (v & 0x1f) << 8 | regs[0xa0 + reg - 0xb0]);
      if (reg >= 0xc0 && reg <= 0xc8) defined.add(reg - 0xc0);
    }
    rows[k].forEach((cell, ch) => {
      const midi = joEffectsOf(cell).find(([t]) => t === CMF_FX.noteByte)?.[1] ?? noteValueToMidi(cell.note), op = Math.floor(ch / 3) * 8 + ch % 3;
      if (cell.instrument) [...REGISTERS.map((reg) => reg + op), 0xc0 + ch].forEach((reg, i) => {
        if (regs[reg] !== grid.sounds[cell.instrument - 1][i]) say(`voice ${ch} register ${reg.toString(16)} is ${regs[reg]}, instrument ${cell.instrument} has ${grid.sounds[cell.instrument - 1][i]}`);
      });
      else if (defined.has(ch)) say(`the player defines the sound of voice ${ch}, no cell shows it`);
      if (midi !== null) {
        notes++;
        const pitch = keyed.get(ch) ?? 0, hz = (pitch & 0x3ff) * 2 ** ((pitch >> 10) - 20) * 49716;
        // The player's table ends at the chip's highest pitch, MIDI note 115.
        if (midi > 115 ? pitch !== 8191 : Math.abs(69 + 12 * Math.log2(hz / 440) - midi) > 0.5) say(`voice ${ch} sounds ${hz} Hz, the cell is MIDI note ${midi}`);
        if (!keyed.delete(ch)) say(`voice ${ch} is not keyed`);
        on[ch] = !joEffectsOf(cell).some(([t]) => t === CMF_FX.keyOff);
      } else if (cell.note) on[ch] = false;
      if (!!(regs[0xb0 + ch] & 0x20) !== on[ch]) say(`voice ${ch} key ${regs[0xb0 + ch] & 0x20}, cells ${on[ch]}`);
    });
    for (const v of keyed.keys()) say(`the player keys voice ${v}, no cell shows it`);
  }
  return { notes, wrong };
}

const EDITS: Record<string, (c: TrackerCell) => TrackerCell | null> = {
  note: (c) => (c.note > 0 && c.note < 90 ? { ...c, note: c.note + 1 } : null),
  clear: (c) => (c.note > 0 && c.note < 97 ? { ...c, note: 0, instrument: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 } : null),
  instrument: (c) => (c.instrument ? { ...c, instrument: c.instrument === 1 ? 2 : 1 } : null),
};

beforeAll(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => setGridBaseline(null));
afterAll(() => { vi.restoreAllMocks(); });

describe("Bob's Adlib Music: the grid is what the player plays", () => {
  it('every update of every song as loaded', async () => {
    expect(SONGS).toHaveLength(29);
    const wrong: Record<string, string[]> = {}, hidden: Record<string, number> = {};
    let notes = 0, updates = 0;
    for (const f of SONGS) {
      const grid = gridOf(f), res = await compare(f, read(f), grid);
      if (res.wrong.length) wrong[f] = [`${res.wrong.length}`, ...res.wrong.slice(0, 3)];
      if (!res.notes) (wrong[f] ??= []).push('no notes');
      if (grid.hidden) hidden[f] = grid.hidden;
      notes += res.notes;
      updates = Math.max(updates, grid.stream.updates);
    }
    process.stdout.write(`[bam] ${notes} notes in ${SONGS.length} songs, hidden ${JSON.stringify(hidden)}, longest ${updates} updates\n`);
    expect(wrong).toEqual({});
  }, 180_000);

  it('every update after a note, clear and instrument edit, through the exporter', async () => {
    const made: Record<string, number> = {};
    for (const f of EDITED) for (const [kind, change] of Object.entries(EDITS)) {
      const song = await load(f), label = `${kind} in ${f}`;
      expect(song.uadePatternLayout?.formatId, label).toBe(BAM_FORMAT_ID);
      setGridBaseline(baselineOf(song.patterns));
      if (!editOnce(song, change)) continue;
      const out = await exportBam(song);
      expect(out.warnings, label).toEqual([]);
      expect(Buffer.compare(out.data, read(f)), label).not.toBe(0);
      const grid = gridOf(f, out.data), loaded = gridOf(f).sounds;
      expect((await compare(f, out.data, grid)).wrong, label).toEqual([]);
      const sound = (sounds: number[][]) => (i: number): string => sounds[i - 1]?.join() ?? '';
      expect(noteStarts(grid, sound(grid.sounds)), label).toEqual(noteStarts(song, sound(loaded)));
      expect(Buffer.compare(new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!)), out.data), label).toBe(0);
      made[kind] = (made[kind] ?? 0) + 1;
    }
    // A song with one sound has no other to choose.
    expect(made).toEqual({ note: EDITED.length, clear: EDITED.length, instrument: EDITED.filter((f) => gridOf(f).sounds.length > 1).length });
  }, 180_000);
});

describe("Bob's Adlib Music: loading, saving and refusals", () => {
  it('opens every song with its own grid and saves it unedited byte-identical', async () => {
    for (const f of SONGS) {
      const song = await load(f);
      expect(song.uadePatternLayout?.formatId, f).toBe(BAM_FORMAT_ID);
      expect(liveEditRoute(song), f).toEqual({ route: 'adplug-module', engine: null });
      expect(selectNativeExporter(song)?.id, f).not.toBe('adPlug');
      setGridBaseline(baselineOf(song.patterns));
      const out = await exportBam(song);
      expect(Buffer.compare(out.data, read(f)), f).toBe(0);
      expect(out.warnings, f).toEqual([]);
    }
  }, 120_000);

  it('plays the edit of a saved project after it is opened again', async () => {
    const song = await load(PLAIN), baseline = baselineOf(song.patterns);
    setGridBaseline(baseline);
    expect(editOnce(song, EDITS.note)).toBe(true);
    const played = new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!));
    expect(Buffer.compare(played, read(PLAIN))).not.toBe(0);
    const { patterns, instruments, adplugFileData, adplugFileName, adplugTicksPerRow } = song;
    const back = await restoreFromStoredBytes({ patterns, instruments, engine: { adplugFileData, adplugFileName, adplugTicksPerRow } } as unknown as Parameters<typeof restoreFromStoredBytes>[0], baseline);
    expect(back.reason).toBeUndefined();
    const reopened = { ...song, ...(back.song.engine as unknown as TrackerSong), patterns: back.song.patterns };
    expect((back.song.engine as unknown as TrackerSong).uadePatternLayout?.formatId).toBe(BAM_FORMAT_ID);
    setGridBaseline(back.baseline);
    expect(Buffer.compare(new Uint8Array(adplugModuleForPlay(reopened, reopened.adplugFileData!)), played)).toBe(0);
  });

  it('refuses what the stream has no bytes for', () => {
    const { layout, patterns, sounds } = gridOf(PLAIN);
    const cells = patterns.flatMap((p, pi) => p.channels.flatMap((c, ci) => c.rows.map((cell, r) => ({ pi, r, ci, cell }))));
    const empty = cells.find((c) => !c.cell.note && !c.cell.instrument)!, note = cells.find((c) => c.cell.note > 0 && c.cell.note < 97)!;
    const on = (at: typeof note, cell: Partial<TrackerCell>) => layout.effectPatches!(at.pi, at.r, at.ci, { ...at.cell, ...cell }).refusal;
    expect(on(empty, { note: 49 })).toMatch(/stores no byte|starts no note/);
    expect(on(note, { instrument: sounds.length + 1 })).toBe(`the song has no instrument ${sounds.length + 1}`);
    expect(on(note, { note: 97 })).toMatch(/stop command is stored/);
    expect(on(note, {})).toBeNull();
  });

  it('shows a note above the grid as its number, and leaves it alone', () => {
    const { layout, patterns } = gridOf(SONGS.find((f) => f.endsWith('chuffy.bam'))!), cell = patterns[0].channels[3].rows[59];
    expect(joEffectsOf(cell)).toEqual([[CMF_FX.noteByte, 120]]);
    expect(layout.effectPatches!(0, 59, 3, cell)).toMatchObject({ patches: [], refusal: null });
    expect(layout.effectPatches!(0, 59, 3, { ...cell, note: 49 }).refusal).toMatch(/above the notes of the grid/);
  });

  it('plays loops, choruses and the end as the player does', async () => {
    // Label 1, a note played three times over (two jumps back), then a chorus of label 2 called once, and the end.
    const song = Uint8Array.from([...Buffer.from('CBMF'), 0x51, 0x10, 60, 128, 0x20, 128, 0x61, 2, 0x52, 0x11, 64, 128, 0x21, 128, 0x70, 0x62, 255, 0x12, 67, 129, 0x00]);
    const grid = gridOf('test.bam', song);
    expect(grid.stream.notes.map((n) => n.note)).toEqual([60, 60, 60, 64, 64, 67]);
    expect((await compare('test.bam', song, grid)).wrong).toEqual([]);
    // A song that jumps for ever ends where it starts over; one that never waits does not hang the import.
    expect(walkBam(Uint8Array.from([...Buffer.from('CBMF'), 0x10, 60, 128, 0x60, 254])).updates).toBe(3);
    expect(walkBam(Uint8Array.from([...Buffer.from('CBMF'), 0x51, 0x61, 253])).notes).toEqual([]);
  });
});
