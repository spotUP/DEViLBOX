/**
 * StoneTracker export on a real song (hypnosphere.spm): a note outside 1-36 keeps the stored note word (it used to zero the word's
 * first byte, end-of-row bit included); an effect on a row with no effect word for it gets a new word put in, the rest of the module
 * moved by those bytes and nothing else changed.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseStoneTrackerFile } from '@/lib/import/formats/StoneTrackerParser';
import { exportStoneTracker } from '@/lib/export/StoneTrackerExporter';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { editedModuleForPlay } from '@/engine/replayer/editedModuleForPlay';
import type { NativeEngineDescriptor } from '@/engine/replayer/wasmEngineRegistry';

// The next play without the export read-back (no stores in a test): the layout writer is the route left.
vi.mock('@/lib/export/nativeExportRouter', () => ({ exportNativeSong: async () => null }));

const dir = join(process.cwd(), 'public/data/songs/stonetracker');
const src = new Uint8Array(readFileSync(join(dir, 'hypnosphere.spm')));
const bank = new Uint8Array(readFileSync(join(dir, 'hypnosphere.sps')));
const parse = (b: Uint8Array): TrackerSong => parseStoneTrackerFile(b, 'hypnosphere.spm', bank);

type Pos = { p: number; c: number; r: number };
function find(song: TrackerSong, want: (pos: Pos) => boolean): Pos {
  for (let p = 0; p < song.patterns.length; p++)
    for (let c = 0; c < song.patterns[p].channels.length; c++)
      for (let r = 0; r < song.patterns[p].length; r++) if (want({ p, c, r })) return { p, c, r };
  throw new Error('no such cell in the real song');
}

/** Every grid cell of `b` that differs from `a`. */
function changedCells(a: TrackerSong, b: TrackerSong): Pos[] {
  const out: Pos[] = [];
  a.patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
    if (JSON.stringify(cell) !== JSON.stringify(b.patterns[p].channels[c].rows[r])) out.push({ p, c, r });
  })));
  return out;
}

afterEach(() => setGridBaseline(null));

async function exportEdit(song: TrackerSong, pos: Pos, edit: object): Promise<{ data: Uint8Array; warnings: string[] }> {
  setGridBaseline(baselineOf(song.patterns));
  const rows = song.patterns[pos.p].channels[pos.c].rows;
  rows[pos.r] = { ...rows[pos.r], ...edit };
  return exportStoneTracker(song);
}

describe('StoneTracker export: notes out of range and effects with no word', () => {
  it('a note outside 1-36 on a row with a note word leaves the module byte-identical', async () => {
    const song = parse(src);
    const pos = find(song, ({ p, c, r }) => song.patterns[p].channels[c].rows[r].note > 0 && getCellFileOffset(song.uadePatternLayout!, p, r, c) >= 0);
    const { data } = await exportEdit(song, pos, { note: 97 });
    expect(data.length).toBe(src.length);
    expect(Buffer.compare(Buffer.from(data), Buffer.from(src))).toBe(0);
  });

  it('an effect on a note row with no effect word is put in; the rest of the module only moves', async () => {
    const song = parse(src);
    const pos = find(song, ({ p, c, r }) => {
      const x = song.patterns[p].channels[c].rows[r];
      return x.note > 0 && x.effTyp === 0 && x.eff === 0 && getCellFileOffset(song.uadePatternLayout!, p, r, c) >= 0;
    });
    const { data, warnings } = await exportEdit(song, pos, { effTyp: 0x0c, eff: 0x20 });
    expect(warnings).toEqual([]);
    expect(data.length).toBe(src.length + 2);
    const back = parse(data);
    const cell = back.patterns[pos.p].channels[pos.c].rows[pos.r];
    expect([cell.effTyp, cell.eff]).toEqual([0x0c, 0x20]);
    // Only cells of the same track pattern row (shared by other positions) change, all to the same new effect.
    for (const d of changedCells(parse(src), back)) {
      expect(d.r).toBe(pos.r);
      expect(back.patterns[d.p].channels[d.c].rows[d.r]).toEqual(cell);
    }
    // Past the header table: the source with two bytes put in, the old last word's end-of-row bit the only other change.
    const tableEnd = 48 + 4 * (((src[36] << 8) | src[37]) + ((src[38] << 8) | src[39]) + ((src[40] << 8) | src[41]));
    let d = tableEnd;
    while (data[d] === src[d]) d++;
    // The first difference is the old last word losing its end-of-row bit; the new word follows it.
    expect([src[d] & 0x80, data[d]]).toEqual([0x80, src[d] & 0x7f]);
    expect(data[d + 1]).toBe(src[d + 1]);
    const at = d + 2;
    expect(Buffer.compare(Buffer.from(data.subarray(at + 2)), Buffer.from(src.subarray(at)))).toBe(0);
    const u32 = (b: Uint8Array, o: number): number => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    for (let o = 48; o < tableEnd; o += 4) expect(u32(data, o)).toBe(u32(src, o) + (u32(src, o) >= at ? 2 : 0));
    expect(Buffer.compare(Buffer.from(data.subarray(0, 48)), Buffer.from(src.subarray(0, 48)))).toBe(0);
  });

  it('an effect on an empty row inside a $7F run splits the run and is put in', async () => {
    const song = parse(src);
    const pos = find(song, ({ p, c, r }) => {
      const x = song.patterns[p].channels[c].rows[r];
      return r > 0 && x.note === 0 && x.instrument === 0 && x.effTyp === 0 && x.eff === 0 && x.effTyp2 === 0 && song.patterns[p].channels[c].rows[r - 1].note === 0
        && song.patterns[p].channels[c].rows[r - 1].effTyp === 0;
    });
    const { data, warnings } = await exportEdit(song, pos, { effTyp: 0x0f, eff: 0x04 });
    expect(warnings).toEqual([]);
    const back = parse(data);
    expect(back.patterns[pos.p].channels[pos.c].rows[pos.r].effTyp).toBe(0x0f);
    expect(back.patterns[pos.p].channels[pos.c].rows[pos.r].eff).toBe(0x04);
    for (const d of changedCells(parse(src), back)) expect(d.r).toBe(pos.r);
  });

  it('the next play loads the module with the inserted effect word and note word, as Export writes it', async () => {
    const song = parse(src);
    const fx = find(song, ({ p, c, r }) => {
      const x = song.patterns[p].channels[c].rows[r];
      return x.note > 0 && x.effTyp === 0 && x.eff === 0 && getCellFileOffset(song.uadePatternLayout!, p, r, c) >= 0;
    });
    const empty = find(song, ({ p, c, r }) => {
      const x = song.patterns[p].channels[c].rows[r];
      return p !== fx.p && r > 0 && x.note === 0 && x.instrument === 0 && x.effTyp === 0 && x.effTyp2 === 0 && song.patterns[p].channels[c].rows[r - 1].note === 0;
    });
    setGridBaseline(baselineOf(song.patterns));
    const fxRows = song.patterns[fx.p].channels[fx.c].rows;
    fxRows[fx.r] = { ...fxRows[fx.r], effTyp: 0x0c, eff: 0x20 };
    const emptyRows = song.patterns[empty.p].channels[empty.c].rows;
    emptyRows[empty.r] = { ...emptyRows[empty.r], note: 13 + 12, instrument: 1 };
    const desc = { key: 'StoneTracker', fileDataKey: 'stoneTrackerFileData' } as unknown as NativeEngineDescriptor;
    const played = await editedModuleForPlay(song, desc);
    expect(played).not.toBeNull();
    const bytes = new Uint8Array(played as Uint8Array);
    const exported = await exportStoneTracker(song);
    expect(exported.warnings).toEqual([]);
    expect(Buffer.compare(Buffer.from(bytes), Buffer.from(exported.data))).toBe(0);
    expect(bytes.length).toBeGreaterThan(src.length);
    const back = parse(bytes);
    const fxCell = back.patterns[fx.p].channels[fx.c].rows[fx.r];
    expect([fxCell.effTyp, fxCell.eff]).toEqual([0x0c, 0x20]);
    const noteCell = back.patterns[empty.p].channels[empty.c].rows[empty.r];
    expect([noteCell.note, noteCell.instrument]).toEqual([25, 1]);
  });
});
