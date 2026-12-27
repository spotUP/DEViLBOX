/**
 * Editing only the note of a cell changed its effect: PreTracker lost the first arpeggio note (it sits in the command nibble, which
 * the grid does not show), Scream Tracker 2 the low digit of the speed byte (the tempo), and a file older than 2.21 a decimal speed.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';
import { encodePreTrackerCell, patchPreTrackerCells, preTrackerStoredCell } from '../PreTrackerExporter';
import { exportSTM } from '../STMExporter';
import { parseSTMFile } from '@/lib/import/formats/STMParser';
import { parsePreTrackerFile } from '@/lib/import/formats/PreTrackerParser';

const bytesOf = (path: string): Uint8Array<ArrayBuffer> => Uint8Array.from(readFileSync(path));
const PRT = 'public/data/songs/pretracker/the little things.prt';
const STM = 'public/data/songs/scream-tracker-2/slideshow i.stm';

describe('PreTracker', () => {
  // The three stored bytes: flag 40 in byte 0 = arpeggio of (byte 1 low nibble, byte 2 high, byte 2 low); without it the nibble is a command.
  it.each([
    ['an arpeggio with a first note', [0x40 | 13, 0x37, 0x4C], [0x40 | 14, 0x37, 0x4C]],
    ['an arpeggio of three zeros', [0x40 | 13, 0x30, 0x00], [0x40 | 14, 0x30, 0x00]],
    ['play second instrument', [13, 0x30, 0x05], [14, 0x30, 0x05]],
  ])('keeps %s', (_name, stored, want) => {
    const shown = { note: 25, instrument: 3, effTyp: 0, eff: stored[2] };
    expect(encodePreTrackerCell({ ...shown, note: 26 }, Uint8Array.from(stored))).toEqual(want);
    expect(encodePreTrackerCell({ ...shown, effTyp: 0x0C, eff: 0x20 }, Uint8Array.from(stored))).toEqual([13, 0x3C, 0x20]);
  });

  it('a saved note edit changes only the note bits of its row, in every cell with an effect', async () => {
    const raw = bytesOf(PRT);
    const song = await parsePreTrackerFile(raw.slice().buffer, 'song.prt');
    for (const pattern of song.patterns) for (const ch of pattern.channels) for (const cell of ch.rows) {
      if (cell.note >= 13 && cell.note < 60) cell.note += 1;
    }
    const out = raw.slice();
    await patchPreTrackerCells(out, song.patterns, []);
    let changed = 0;
    out.forEach((v, i) => {
      if (v === raw[i]) return;
      changed++;
      expect((v ^ raw[i]) & 0xC0).toBe(0); // byte 0 of a row: instrument bit and arpeggio flag stay
      expect([out[i + 1], out[i + 2]]).toEqual([raw[i + 1], raw[i + 2]]);
    });
    expect(changed).toBeGreaterThan(20);
  });

  it('reads the loaded row, and none past the file', () => {
    const raw = bytesOf(PRT);
    expect(preTrackerStoredCell(raw, 1, 0)).toHaveLength(3);
    expect(preTrackerStoredCell(raw, 0, 0)).toBeUndefined();
    expect(preTrackerStoredCell(raw, 100000, 0)).toBeUndefined();
  });
});

describe('Scream Tracker 2', () => {
  /** The song with the first note's effect bytes set in the file, loaded; and where that cell is. */
  async function load(command: number, param: number, minor?: number) {
    const raw = bytesOf(STM);
    const first = await parseSTMFile(raw.slice().buffer, 'song.stm');
    const layout = first.uadePatternLayout!;
    const at = { p: 0, r: 0, c: 0 };
    first.patterns.some((pat, p) => pat.channels.some((ch, c) => ch.rows.some((g, r) => {
      if (r === 0 || g.note < 13 || g.note > 60) return false;
      Object.assign(at, { p, r, c });
      return true;
    })));
    const off = getCellFileOffset(layout, at.p, at.r, at.c);
    raw[off + 2] = (raw[off + 2] & 0xF0) | command;
    raw[off + 3] = param;
    if (minor !== undefined) raw[31] = minor;
    const song = await parseSTMFile(raw.slice().buffer, 'song.stm');
    setGridBaseline(baselineOf(song.patterns));
    return { raw, song, off, cell: song.patterns[at.p].channels[at.c].rows[at.r] };
  }
  const saved = async (song: Awaited<ReturnType<typeof parseSTMFile>>, off: number) =>
    [...new Uint8Array((await exportSTM(song)).data).subarray(off, off + 4)];

  it.each([['2.21', 0x65, 21], ['2.10, decimal speed', 65, 10]])('a note edit keeps the speed and tempo byte (version %s)', async (_v, param, minor) => {
    const { raw, song, off, cell } = await load(1, param, minor);
    expect([cell.effTyp, cell.eff]).toEqual([0x0F, 6]);
    cell.note += 1;
    const got = await saved(song, off);
    expect(got.slice(1)).toEqual([...raw.subarray(off + 1, off + 4)]);
    expect(got[0]).not.toBe(raw[off]);
  });

  it('an edited speed is stored as the version of the file counts it', async () => {
    for (const [minor, want] of [[21, 0x50], [10, 50]]) {
      const { song, off, cell } = await load(1, minor === 10 ? 65 : 0x65, minor);
      cell.eff = 5;
      expect((await saved(song, off))[3]).toBe(want);
    }
  });

  it('a note edit keeps a position jump the grid shows on the row where the player jumps', async () => {
    const { raw, song, off, cell } = await load(2, 1);
    cell.note += 1;
    expect((await saved(song, off)).slice(2)).toEqual([...raw.subarray(off + 2, off + 4)]);
  });
});
