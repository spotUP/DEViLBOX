/**
 * GlueMon octave: the grid names a note by the pitch heard, the period the player writes to Paula over a 32-byte wave.
 * Owner, 2026-12-23, on memphis.glue: "it shows octave 0 and 1 in the pattern editor". The names were those of the
 * periods, which fit a recorded sample; a 32-byte wave sounds two octaves higher.
 * The player (third-party/uade-3.05/players/GlueMon, lookup at file offset 0x55e) masks the note byte even and reads
 * a word from its 49-entry period table at 0x6c0, with no transpose. This test reads that table from the binary.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { parseGlueMonFile } from '@/lib/import/formats/GlueMonParser';
import { exportGlueMon } from '@/lib/export/GlueMonExporter';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';
import { AMIGA_PAL_FREQUENCY } from '@/engine/replayer/PeriodTables';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { midiToNoteValue, noteValueName, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';

const read = (...p: string[]) => new Uint8Array(readFileSync(join(process.cwd(), ...p)));
const player = read('third-party/uade-3.05/players/GlueMon');
const periods = Array.from({ length: 49 }, (_, i) => (player[0x6c0 + i * 2] << 8) | player[0x6c1 + i * 2]);
/** The grid note of the pitch heard: one 32-byte wave is one cycle. A4 = 440 Hz = MIDI 69. */
const heardNote = (period: number) => midiToNoteValue(Math.round(69 + 12 * Math.log2(AMIGA_PAL_FREQUENCY / (period * 32) / 440)));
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

describe('GlueMon notes carry the name of the pitch they sound', () => {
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
        if (v > 0x61) { if (name !== 'memphis.glue' || c !== 3) expect(cell.note).toBe(0); return; } // drum lane: below
        notes++;
        const want = heardNote(periods[(v & 0xfe) >> 1]);
        if (cell.note !== want) offBy[cell.note - want] = (offBy[cell.note - want] ?? 0) + 1;
      })));
    }
    expect(offBy).toEqual({});
    expect(notes).toBe(628);
  });

  it('every byte of the table decodes to the pitch it sounds and encodes back', () => {
    const layout = load('memphis.glue').song.uadePatternLayout!;
    periods.forEach((period, i) => {
      const note = layout.decodeCell!(new Uint8Array([i * 2])).note;
      expect(note, `period ${period}`).toBe(heardNote(period));
      expect(layout.encodeCell({ note } as never)[0]).toBe(i * 2);
    });
    expect(noteValueName(layout.decodeCell!(new Uint8Array([0x48])).note)).toBe('C-4');
  });

  it('no song sits in octave 0', () => {
    for (const name of SONGS) for (const pat of load(name).song.patterns) for (const ch of pat.channels) for (const cell of ch.rows) {
      if (cell.note !== 0) expect(cell.note, name).toBeGreaterThanOrEqual(13);
    }
  });

  it.each(SONGS)('%s exports byte-identical unedited', async (name) => {
    const { raw, song } = load(name);
    const out = await exportGlueMon(song);
    expect(diffAt(out.data, raw)).toEqual([]);
    expect(out.data.length).toBe(raw.length);
    expect(out.warnings).toEqual([]);
  });

  it('a typed C-4 stores the byte of period 428, on a rest and on a note', async () => {
    for (const pick of [(b: number) => b === 0xff, (b: number) => b < 0x48 && !(b & 1)]) {
      const r = await typeNote(49, pick);
      expect(r.changed).toEqual([r.at]);
      expect(periods[r.byte >> 1]).toBe(428);
      expect(r.warnings).toEqual([]);
    }
  });

  it('the lowest note, C-1, is stored', async () => {
    const r = await typeNote(13, (b) => b === 0xff);
    expect(r.changed).toEqual([r.at]);
    expect(periods[r.byte >> 1]).toBe(3424);
  });

  it('a note above the table is not written and is reported', async () => {
    const r = await typeNote(62, (b) => b === 0xff); // C#5: the table ends at 214 = C-5
    expect(r.changed).toEqual([]);
    expect(r.warnings).toHaveLength(1);
  });

  it('a typed note-off stores the byte that clears the voice', async () => {
    expect((await typeNote(97, (b) => b < 0x48)).byte).toBe(0xfe);
  });
});

/** Start period minus slide step of each drum command 0xC8-0xCF, read from the player's code: the first AUD3PER write. */
const drumPeriods = Array.from({ length: 8 }, (_, i) => {
  const word = (at: number) => (player[at] << 8) | player[at + 1];
  let at = 0x3b0;
  while (word(at) !== 0x0c01 || word(at + 2) !== 0xc8 + i) at += 2; // cmpi.b #command,d1
  while (word(at) !== 0x397c) at += 2; // move.w #period,0(a4) ; move.w #step,2(a4)
  expect([word(at + 4), word(at + 6), word(at + 10)]).toEqual([0, 0x397c, 2]);
  return (word(at + 2) - word(at + 8)) & 0xffff;
});

/** A drum starts between two notes of the table: it carries the name of the nearest period, two octaves up like the notes. */
const drumNote = (period: number) => pitchToNoteValue(periodToPitch(period) + 24);

describe('memphis.glue channel 4 shows the drums it plays', () => {
  afterEach(() => setGridBaseline(null));
  const raw = read('public/data/songs/gluemon/memphis.glue');
  const loadInApp = () => parseModuleToSong(new File([raw.slice().buffer as ArrayBuffer], 'memphis.glue'));

  it('every drum command has the note its sound starts on and its own instrument, every rest is empty', async () => {
    expect(drumPeriods).toEqual([2063, 1788, 502, 654, 954, 1258, 614, 614]);
    const song = await loadInApp();
    let drums = 0;
    song.patterns.forEach((pat, p) => pat.channels[3].rows.forEach((cell, r) => {
      const v = raw[getCellFileOffset(song.uadePatternLayout!, p, r, 3)];
      if (v === 0xff) { expect([cell.note, cell.instrument]).toEqual([0, 0]); return; }
      drums++;
      expect([cell.note, cell.instrument], `pattern ${p} row ${r}`).toEqual([drumNote(drumPeriods[v - 0xc8]), v - 0xc4]);
    }));
    expect(drums).toBe(94);
    expect(diffAt((await exportGlueMon(song)).data, raw)).toEqual([]);
  });

  it.each([
    ['a new instrument number selects that command', { instrument: 9 }, 0xcd, 0],
    ['a typed drum note selects its command', { note: drumNote(502) }, 0xca, 0],
    ['a cleared cell becomes a rest', { note: 0, instrument: 0 }, 0xff, 0],
    ['a note no command starts on is refused, never written as a note byte', { note: 49 }, null, 1],
  ])('%s', async (_name, edit, byte, warnings) => {
    const song = await loadInApp();
    setGridBaseline(baselineOf(song.patterns));
    const rows = song.patterns[1].channels[3].rows;
    const row = rows.findIndex((c) => c.instrument === 4);
    const at = getCellFileOffset(song.uadePatternLayout!, 1, row, 3);
    rows[row] = { ...rows[row], ...edit };
    const out = await exportGlueMon(song);
    expect(out.data[at]).toBe(byte ?? raw[at]);
    expect(diffAt(out.data, raw)).toEqual(byte === null ? [] : [at]);
    expect(out.warnings).toHaveLength(warnings);
  });
});
