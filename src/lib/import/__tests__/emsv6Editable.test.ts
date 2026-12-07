/**
 * EMS v6 (perception.ems) is editable: the grid is read from the sub-song's track lists and pattern command streams, an
 * unedited export is byte-identical, and an edited note cell changes the one note byte of the command that played it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseEMSv6File, isEMSv6Format } from '@/lib/import/formats/EMSv6Parser';
import { exportEmsV6 } from '@/lib/export/EmsV6Exporter';
import { periodToNote } from '@/lib/amiga/periodNotes';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import { soundedGridNote } from '@/engine/uade/soundedGridNote';

const NAME = 'perception.ems';
const raw = readFileSync(`public/data/songs/ems/${NAME}`);
const bytes = new Uint8Array(raw);
const load = () => parseEMSv6File(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, NAME);
const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);

describe('EMS v6 grid and export', () => {
  it('is detected, and the old EMS 1.24 header is not', () => {
    expect(isEMSv6Format(bytes)).toBe(true);
    expect(isEMSv6Format(new Uint8Array(bytes.length))).toBe(false);
  });

  it('reads cells from the command stream: the first note of voice 1 is the 0x32 at 0x242, speed 3 long, on row 2', () => {
    const song = load();
    const first = song.uadeVariableLayout!.noteBytes!.find((n) => n.channel === 0 && n.note >= 1 && n.offset === 0x242)!;
    expect(first).toMatchObject({ pattern: 0, row: 2, offset: 0x242, note: 15 });
    expect(bytes[0x242]).toBe(0x32);
    const rows = song.patterns[0].channels[0].rows;
    expect(rows[2].note).toBe(15);
    expect(rows[5].note).toBe(13);
    expect(bytes[0x242 + 3]).toBe(0x30);
    // The rows between two notes are empty: a note lasts as many rows as its speed.
    expect([rows[3].note, rows[4].note]).toEqual([0, 0]);
    // Every note cell names the file byte that played it, inside the pattern section.
    for (const n of song.uadeVariableLayout!.noteBytes!) {
      expect(n.offset).toBeGreaterThanOrEqual(0x232);
      expect(n.offset).toBeLessThan(0x1ae + 0x70a);
      const shown = song.patterns[n.pattern].channels[n.channel].rows[n.row].note;
      // A linear note above 61 can be a table index 97+ (the cell then shows no note); every other cell shows its note.
      if (shown !== 0) expect(shown).toBe(n.note);
    }
  });

  it('an unedited song exports byte-identical', async () => {
    const song = load();
    setGridBaseline(baselineOf(song.patterns));
    const r = await exportEmsV6(song);
    expect(r.warnings).toEqual([]);
    expect(r.data.length).toBe(bytes.length);
    expect(diffAt(r.data, bytes)).toEqual([]);
  });

  it('an edited note cell changes its note byte and nothing else, and reloads in the same cell', async () => {
    const song = load();
    setGridBaseline(baselineOf(song.patterns));
    song.patterns[0].channels[0].rows[2].note = 17;
    const r = await exportEmsV6(song);
    expect(r.warnings).toEqual([]);
    expect(diffAt(r.data, bytes)).toEqual([0x242]);
    expect(r.data[0x242]).toBe(0x34);
    const back = parseEMSv6File(r.data.buffer.slice(0) as ArrayBuffer, NAME);
    expect(back.patterns[0].channels[0].rows[2].note).toBe(17);
  });

  it('a track-list transpose (0xFDnn) stays out of the cell: typed note in the grid, nn in playTranspose, byte-exact save', async () => {
    // No EMS v6 file at hand uses 0xFDnn, so voice 1's first list word of perception.ems (0xFB03 repeat at 0xBC) becomes 0xFD0C.
    const tp = new Uint8Array(bytes);
    expect([tp[0xbc], tp[0xbd]]).toEqual([0xfb, 0x03]);
    tp.set([0xfd, 0x0c], 0xbc);
    const loadTp = () => parseEMSv6File(tp.buffer.slice(0) as ArrayBuffer, NAME);
    const song = loadTp();
    const layout = song.uadeVariableLayout!;
    const n = layout.noteBytes!.find((x) => x.channel === 0 && x.offset === 0x242)!;
    expect(song.patterns[n.pattern].channels[0].rows[n.row].note).toBe(0x32 - 35);
    expect(n.note).toBe(0x32 - 35);
    expect(layout.playTranspose!(n.pattern, n.row, 0)).toBe(12);
    expect(layout.playTranspose!(n.pattern, n.row, 1)).toBe(0);
    // The shared sounded-pitch reader adds it: no EMS branch needed.
    expect(soundedGridNote(layout, 0x32 - 35, n.pattern, n.row, 0)).toBe(0x32 - 35 + 12);
    setGridBaseline(baselineOf(song.patterns));
    const same = await exportEmsV6(song);
    expect(same.warnings).toEqual([]);
    expect(diffAt(same.data, tp)).toEqual([]);
    song.patterns[n.pattern].channels[0].rows[n.row].note = 17;
    const edited = await exportEmsV6(song);
    expect(diffAt(edited.data, tp)).toEqual([0x242]);
    expect(edited.data[0x242]).toBe(0x34);
  });

  it('a track-list instrument shift (0xFCnn) stays out of the cell: typed instrument in the grid, nn in playInstrumentTranspose, byte-exact save', async () => {
    // No EMS v6 file at hand uses 0xFCnn either: the same list word (0xFB03 at 0xBC) becomes 0xFC05.
    const sh = new Uint8Array(bytes);
    sh.set([0xfc, 0x05], 0xbc);
    const plain = load();
    const song = parseEMSv6File(sh.buffer.slice(0) as ArrayBuffer, NAME);
    const layout = song.uadeVariableLayout!;
    const n = layout.noteBytes!.find((x) => x.channel === 0 && x.offset === 0x242)!;
    const typed = plain.patterns[n.pattern].channels[0].rows[n.row].instrument;
    expect(typed).toBeGreaterThan(0);
    expect(plain.uadeVariableLayout!.playInstrumentTranspose!(n.pattern, n.row, 0)).toBe(0);
    expect(song.patterns[n.pattern].channels[0].rows[n.row].instrument).toBe(typed);
    expect(layout.playInstrumentTranspose!(n.pattern, n.row, 0)).toBe(5);
    expect(layout.playInstrumentTranspose!(n.pattern, n.row, 1)).toBe(0);
    setGridBaseline(baselineOf(song.patterns));
    const same = await exportEmsV6(song);
    expect(same.warnings).toEqual([]);
    expect(diffAt(same.data, sh)).toEqual([]);
  });

  it('a note typed on an empty row splits the command that covers it: speed commands around it, offsets and size follow, reload shows it', async () => {
    const song = load();
    setGridBaseline(baselineOf(song.patterns));
    // Row 3 is the second row of the 0x32 at 0x242 (speed 3): one row of it, two rows of the typed note, speed back to 3.
    song.patterns[0].channels[0].rows[3].note = 20;
    const r = await exportEmsV6(song);
    expect(r.warnings).toEqual([]);
    expect([...r.data.subarray(0x242, 0x24a)]).toEqual([0xfd, 0x01, 0x32, 0xfd, 0x02, 20 + 35, 0xfd, 0x03]);
    // Seven bytes more, and one 0xFF pad: the instruments behind the section are read as words.
    expect(r.data.length).toBe(bytes.length + 8);
    const was = new DataView(bytes.buffer, bytes.byteOffset), now = new DataView(r.data.buffer, r.data.byteOffset);
    const end = 0x1ae + was.getUint32(0x16);
    expect(now.getUint32(0x16)).toBe(was.getUint32(0x16) + 8);
    expect(now.getUint32(0x1ae)).toBe(was.getUint32(0x1ae));
    expect(now.getUint32(0x1ae + 4)).toBe(was.getUint32(0x1ae + 4) + 7);
    // Everything behind the split command is the old bytes, further on.
    expect([...r.data.subarray(0x24a, end + 7)]).toEqual([...bytes.subarray(0x243, end)]);
    expect(r.data[end + 7]).toBe(0xff);
    expect([...r.data.subarray(end + 8)]).toEqual([...bytes.subarray(end)]);
    const again = parseEMSv6File(r.data.buffer.slice(r.data.byteOffset, r.data.byteOffset + r.data.byteLength) as ArrayBuffer, NAME);
    const rows = again.patterns[0].channels[0].rows;
    expect([rows[2].note, rows[3].note, rows[4].note, rows[5].note]).toEqual([15, 20, 0, 13]);
    expect(again.patterns.length).toBe(song.patterns.length);
  });

  it('refuses a removed note and keeps the module', async () => {
    const song = load();
    setGridBaseline(baselineOf(song.patterns));
    song.patterns[0].channels[0].rows[5].note = 0;
    const r = await exportEmsV6(song);
    expect(r.warnings.length).toBe(1);
    expect(diffAt(r.data, bytes)).toEqual([]);
  });

  it('pitch: table index 60 is period 428 (replayer table) and sits on the shared period naming; index 36 is grid note 1', () => {
    const song = load();
    const notes = song.uadeVariableLayout!.noteBytes!;
    // Byte 0x32 (index 50, no transpose on voice 1) shows note 15 = the period of replayer table index 50.
    expect(notes.find((n) => n.offset === 0x242)!.note).toBe(0x32 - 35);
    expect(periodToNote(762)).toBe(15);
    expect(periodToNote(428)).toBe(25);
    expect(periodToNote(1712)).toBe(1);
    const histogram = new Array<number>(8).fill(0);
    for (const n of notes) if (n.note >= 1 && n.note <= 96) histogram[Math.floor((n.note - 1) / 12)]++;
    expect(histogram[2]).toBeGreaterThan(histogram[0]);
  });

  it('notes below the grid and at table index 97+ are events with no grid pitch; editing one moves its byte from its true index', async () => {
    const song = load();
    const low = song.uadeVariableLayout!.noteBytes!.filter((n) => song.patterns[n.pattern].channels[n.channel].rows[n.row].note === 0);
    // Both kinds exist in perception.ems: index 0 / 2 (below the grid) and index 110 (reads into the next table).
    const below = low.find((n) => n.note < 1)!;
    const above = low.find((n) => n.note >= 1)!;
    expect(low.length).toBe(72);
    expect(below).toBeDefined();
    expect(above.note).toBe(75);
    for (const n of [below, above]) {
      const fresh = load();
      setGridBaseline(baselineOf(fresh.patterns));
      fresh.patterns[n.pattern].channels[n.channel].rows[n.row].note = 20;
      const r = await exportEmsV6(fresh);
      expect(r.warnings).toEqual([]);
      const changed = diffAt(r.data, bytes);
      expect(changed).toContain(n.offset);
      expect(changed.length).toBeLessThanOrEqual(4);
      expect(r.data[n.offset]).toBe(bytes[n.offset] + (20 - n.note));
      const back = parseEMSv6File(r.data.buffer.slice(0) as ArrayBuffer, NAME);
      expect(back.patterns[n.pattern].channels[n.channel].rows[n.row].note).toBe(20);
    }
  });
});
