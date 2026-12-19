/**
 * GlueMon octave: the grid names a note by the period the player writes to Paula.
 * The player (third-party/uade-3.05/players/GlueMon, lookup at file offset 0x55e) masks the note byte even and reads
 * a word from its 49-entry period table at 0x6c0, with no transpose. This test reads that table from the binary.
 * Was: byte / 2 + 1, twelve semitones above the period's name.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseGlueMonFile } from '@/lib/import/formats/GlueMonParser';
import { exportGlueMon } from '@/lib/export/GlueMonExporter';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { noteValueName } from '@/lib/tracker/noteValue';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';

const read = (...p: string[]) => new Uint8Array(readFileSync(join(process.cwd(), ...p)));
const player = read('third-party/uade-3.05/players/GlueMon');
const periods = Array.from({ length: 49 }, (_, i) => (player[0x6c0 + i * 2] << 8) | player[0x6c1 + i * 2]);
const SONGS = ['gnu-song.glue', 'memphis.glue'];
const load = (name: string) => {
  const raw = read('public/data/songs/gluemon', name);
  return { raw, song: parseGlueMonFile(raw.slice().buffer as ArrayBuffer, name) };
};
const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);

/** Type a note over the first note byte that passes `pick`, export, and return the changed offsets. */
async function typeNote(note: number, pick: (byte: number) => boolean) {
  const { raw, song } = load('memphis.glue');
  const layout = song.uadePatternLayout!;
  setGridBaseline(baselineOf(song.patterns));
  for (let p = 0; p < song.patterns.length; p++) {
    for (let c = 0; c < 3; c++) {
      const rows = song.patterns[p].channels[c].rows;
      const row = rows.findIndex((_, r) => pick(raw[getCellFileOffset(layout, p, r, c)]));
      if (row < 0) continue;
      const at = getCellFileOffset(layout, p, row, c);
      rows[row] = { ...rows[row], note };
      const out = await exportGlueMon(song);
      return { at, before: raw[at], byte: out.data[at], changed: diffAt(out.data, raw), warnings: out.warnings };
    }
  }
  throw new Error('no such cell');
}

describe('GlueMon notes carry the name of their Paula period', () => {
  afterEach(() => setGridBaseline(null));

  it('every note of the real songs, against the table in the player', () => {
    expect(periods.slice(0, 2)).toEqual([3424, 3232]);
    expect(periods[36]).toBe(428);
    let notes = 0;
    const offBy: Record<string, number> = {};
    for (const name of SONGS) {
      const { raw, song } = load(name);
      const layout = song.uadePatternLayout!;
      song.patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
        const v = raw[getCellFileOffset(layout, p, r, c)];
        if (v > 0x61) { expect(cell.note).toBe(0); return; }
        notes++;
        const want = periodToGridNote(periods[(v & 0xfe) >> 1]);
        if (cell.note !== want) offBy[cell.note - want] = (offBy[cell.note - want] ?? 0) + 1;
      })));
    }
    expect(offBy).toEqual({});
    expect(notes).toBe(628);
  });

  it('every byte of the table decodes to its period name and encodes back', () => {
    const layout = load('memphis.glue').song.uadePatternLayout!;
    periods.forEach((period, i) => {
      const note = layout.decodeCell!(new Uint8Array([i * 2])).note;
      expect(note, `period ${period}`).toBe(periodToGridNote(period));
      expect(layout.encodeCell({ note } as never)[0]).toBe(i * 2);
    });
    expect(noteValueName(layout.decodeCell!(new Uint8Array([0x48])).note)).toBe('C-2');
  });

  it.each(SONGS)('%s exports byte-identical unedited', async (name) => {
    const { raw, song } = load(name);
    const out = await exportGlueMon(song);
    expect(diffAt(out.data, raw)).toEqual([]);
    expect(out.data.length).toBe(raw.length);
    expect(out.warnings).toEqual([]);
  });

  it('a typed C-2 stores the byte of period 428, on a rest and on a note', async () => {
    for (const pick of [(b: number) => b === 0xff, (b: number) => b < 0x48 && !(b & 1)]) {
      const r = await typeNote(25, pick);
      expect(r.changed).toEqual([r.at]);
      expect(periods[r.byte >> 1]).toBe(428);
      expect(r.warnings).toEqual([]);
    }
  });

  it('the octave below C-0 is stored, not raised', async () => {
    const r = await typeNote(-12, (b) => b === 0xff);
    expect(r.changed).toEqual([r.at]);
    expect(periods[r.byte >> 1]).toBe(3424);
  });

  it('a note above the table is not written and is reported', async () => {
    const r = await typeNote(38, (b) => b === 0xff); // C#3: the table ends at 214 = C-3
    expect(r.changed).toEqual([]);
    expect(r.warnings).toHaveLength(1);
  });

  it('a typed note-off stores the byte that clears the voice', async () => {
    expect((await typeNote(97, (b) => b < 0x48)).byte).toBe(0xfe);
  });
});
