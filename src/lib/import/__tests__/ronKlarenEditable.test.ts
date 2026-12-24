/**
 * Ron Klaren: a note command is 2 bytes (period index, wait). An unedited song exports byte-identical; a one-note edit
 * changes only that command's period-index byte and keeps its wait byte.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseRonKlarenFile } from '@/lib/import/formats/RonKlarenParser';
import { exportRonKlaren } from '@/lib/export/RonKlarenExporter';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';
import { getEditableFormat } from '@/lib/formats/EditableFormatRegistry';
import '@/lib/formats/EditableFormatRegistry.builtins';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { audibleShift } from '@/lib/amiga/audibleShift';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { isLowOctaveNote, noteValueToPitch, PITCH_LOWEST } from '@/lib/tracker/noteValue';
import { ronKlarenGridNote, ronKlarenNoteIndex } from '@/engine/uade/encoders/RonKlarenEncoder';

const NAME = 'astra 2.rk';
const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/ron-klaren', NAME)));
const load = () => parseRonKlarenFile(raw.slice(), NAME)!;
const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);

describe('Ron Klaren is editable', () => {
  it('is registered with its exporter', () => {
    expect(getEditableFormat('ronKlaren')?.exporter?.fn).toBe('exportRonKlaren');
  });

  it('an unedited song exports byte-identical', async () => {
    expect(Array.from((await exportRonKlaren(load())).data)).toEqual(Array.from(raw));
  });

  // Finds a placed note cell; `transposed` picks one played under a track transpose.
  function findCell(song: ReturnType<typeof load>, transposed: boolean) {
    const layout = song.uadePatternLayout!;
    for (let p = 0; p < song.patterns.length; p++) {
      for (let c = 0; c < 4; c++) {
        for (let i = 0; i < song.patterns[p].channels[c].rows.length; i++) {
          const n = song.patterns[p].channels[c].rows[i].note;
          const at = getCellFileOffset(layout, p, i, c);
          if (n > 14 && n < 60 && at >= 0 && (layout.playTranspose!(p, i, c) !== 0) === transposed) return { p, c, i, at };
        }
      }
    }
    return null;
  }

  for (const transposed of [false, true]) {
    it(`a one-note edit on a ${transposed ? 'transposed' : 'plain'} track changes only that command period-index byte`, async () => {
      const song = load();
      const found = findCell(song, transposed);
      if (!found) { expect(transposed).toBe(false); return; } // astra 2 transposes every track (-24): no plain one to find
      setGridBaseline(baselineOf(song.patterns));
      const { p, c, i, at } = found;
      const cell = song.patterns[p].channels[c].rows[i];
      song.patterns[p].channels[c].rows[i] = { ...cell, note: cell.note + 1 };
      const out = (await exportRonKlaren(song)).data;
      expect(diffAt(out, raw)).toEqual([at]);
      expect(out[at]).toBe(raw[at] + 1);
      setGridBaseline(null);
    });
  }

  it('a song with notes in the octave below C-0 saves in its own format', async () => {
    // The corpus has no such note of its own: type B-1 (below C-0) on the first cell whose instrument and transpose can play it.
    const song = load();
    const layout = song.uadePatternLayout!;
    setGridBaseline(baselineOf(song.patterns));
    const low = song.patterns.flatMap((p, pi) => p.channels.flatMap((c, ch) => c.rows.flatMap((cell, row) => (
      cell.note && getCellFileOffset(layout, pi, row, ch) >= 0 && !layout.effectPatches!(pi, row, ch, { ...cell, note: -1 }).refusal ? [{ pi, ch, row }] : []))))[0];
    expect(low, 'a cell that can hold B-1').toBeDefined();
    const rows = song.patterns[low.pi].channels[low.ch].rows;
    rows[low.row] = { ...rows[low.row], note: -1 };
    expect(isLowOctaveNote(rows[low.row].note)).toBe(true);
    const res = await exportNativeSong(song);
    setGridBaseline(null);
    expect(parseRonKlarenFile(res!.data as Uint8Array, NAME)!.patterns[low.pi].channels[low.ch].rows[low.row].note).toBe(-1);
  });

  type Cells = Array<{ note: number; instrument: number; transpose: number }>;
  const line = (song: ReturnType<typeof load>, c: number): Cells => song.patterns.flatMap((p, pi) =>
    p.channels[c].rows.map((r, i) => ({ note: r.note, instrument: r.instrument, transpose: song.uadePatternLayout!.playTranspose!(pi, i, c) })));

  /** Type notes on rows inside a wait, save, load the result. */
  async function typeInWaits(edits: Array<{ c: number; i: number; note: number; instrument?: number }>) {
    const song = load();
    setGridBaseline(baselineOf(song.patterns));
    for (const { c, i, note, instrument } of edits) {
      expect(getCellFileOffset(song.uadePatternLayout!, 0, i, c), 'the row is inside a wait').toBe(-1);
      song.patterns[0].channels[c].rows[i] = { ...song.patterns[0].channels[c].rows[i], note, instrument: instrument ?? 0 };
    }
    const res = await exportRonKlaren(song);
    setGridBaseline(null);
    return { res, back: parseRonKlarenFile(res.data, NAME)! };
  }
  /** Rows whose cell differs, as [channel, row, note]. */
  const changed = (back: ReturnType<typeof load>) => [0, 1, 2, 3].flatMap((c) => {
    const was = line(load(), c);
    const now = line(back, c);
    expect(now.length).toBe(was.length);
    return now.flatMap((v, i) => (JSON.stringify(v) === JSON.stringify(was[i]) ? [] : [[c, i, v.note, v.instrument]]));
  });
  /** Silent instruments (all envelope points 0) show in the grid too. */
  const sounds = (song: ReturnType<typeof load>, id: number) => song.instruments.find((s) => s.id === id)!.ronKlaren!.adsr.some((a) => a.point > 0);
  /** A wait of the first pattern that follows a sounding note: the first row inside it. */
  const waitAfterNote = (c: number) => {
    const song = load();
    const rows = song.patterns[0].channels[c].rows;
    const i = rows.findIndex((r, k) => r.note > 0 && sounds(song, r.instrument) && getCellFileOffset(song.uadePatternLayout!, 0, k + 1, c) === -1);
    expect(i).toBeGreaterThanOrEqual(0);
    return { i: i + 1, note: rows[i].note, instrument: rows[i].instrument };
  };

  it('a note typed inside a wait is saved, and nothing else moves', async () => {
    const { i, note, instrument } = waitAfterNote(0);
    const { res, back } = await typeInWaits([{ c: 0, i, note: note + 1 }]);
    expect(res.warnings).toEqual([]);
    const diff = changed(back);
    expect(diff).toContainEqual([0, i, note + 1, instrument]);
    // Other rows change only where the same track plays again: the same typed note.
    expect(diff.every((d) => d[2] === note + 1)).toBe(true);
  });

  it('a note typed inside a wait with another instrument leaves the instruments after it alone', async () => {
    const { i, note, instrument } = waitAfterNote(0);
    const song = load();
    // A sounding one: for the silent instrument 1 this note would be period index -11, and a note byte is 0 to 127.
    const other = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).find((r) => r.note > 0 && r.instrument !== instrument && sounds(song, r.instrument))!.instrument;
    const { res, back } = await typeInWaits([{ c: 0, i, note: note + 1, instrument: other }]);
    expect(res.warnings).toEqual([]);
    const diff = changed(back);
    expect(diff).toContainEqual([0, i, note + 1, other]);
    expect(diff.every((d) => d[2] === note + 1 && d[3] === other)).toBe(true);
  });

  it('two notes typed inside waits are both saved', async () => {
    const a = waitAfterNote(0);
    const b = waitAfterNote(1);
    const { res, back } = await typeInWaits([{ c: 0, i: a.i, note: a.note + 1 }, { c: 1, i: b.i, note: b.note + 1 }]);
    expect(res.warnings).toEqual([]);
    expect(line(back, 0)[a.i].note).toBe(a.note + 1);
    expect(line(back, 1)[b.i].note).toBe(b.note + 1);
  });

  it('the grown module is still one loadable Amiga code hunk with its relocations behind it', async () => {
    const { i, note } = waitAfterNote(0);
    const { res: { data } } = await typeInWaits([{ c: 0, i, note: note + 1 }]);
    const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at);
    const end = (b: Uint8Array) => 32 + u32(b, 28) * 4;
    expect(u32(data, 20) & 0x3fffffff).toBe(u32(data, 28));
    expect(data.length - raw.length).toBe(end(data) - end(raw));
    expect(Array.from(data.subarray(end(data)))).toEqual(Array.from(raw.subarray(end(raw))));
  });

  it('maps every period-table index to the grid note of its period and back, for each wave length', () => {
    const periods = [6848, 6464, 6096, 5760, 5424, 5120, 4832, 4560, 4304, 4064, 3840, 3616].flatMap((p, k) => [0, 1, 2, 3, 4].map((o) => ({ index: k + 12 * o, period: p / 2 ** o })));
    for (const shift of [0, audibleShift(8), audibleShift(16), audibleShift(32)]) {
      for (const { index, period } of periods) {
        const note = ronKlarenGridNote(index, shift);
        if (note === 0) { expect(periodToPitch(period) + shift).toBeLessThan(PITCH_LOWEST); continue; }
        expect(noteValueToPitch(note)).toBe(periodToPitch(period) + shift);
        expect(ronKlarenNoteIndex(note, shift)).toBe(index);
      }
    }
  });
});
