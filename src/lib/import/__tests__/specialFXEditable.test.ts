/**
 * Special FX (wildwheels_ingame.jd) is editable: the grid is read from sub-song 1's voices, every track list and played
 * pattern's carrier rows encode back to its file bytes, an unedited export is byte-identical, and an edited note cell
 * changes exactly the note byte that played it, through the export router the live edit uses.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseSpecialFXFile, analyseSpecialFX } from '@/lib/import/formats/SpecialFXParser';
import { exportSpecialFX } from '@/lib/export/SpecialFXExporter';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { encodeRobHubbardPattern } from '@/engine/uade/encoders/RobHubbardEncoder';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';

const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);

// The Atari ST rips carry the same driver under a .doda suffix (census row special-fx-st/- unknown/batmanthemovie.doda).
describe.each(['wildwheels_ingame.jd', '- unknown/batmanthemovie.doda', '- unknown/battlecommand.doda', 'Keith Tinman/pushover menu.doda', 'Jonathan Dunn/voyager.doda', '- unknown/robocop2 river.doda', '- unknown/terminator2.doda', '- unknown/elf.doda', '- unknown/headoverheels.doda', 'Jonathan Dunn/newzealandstory.doda', 'Matthew Cannon/navyseals.doda'])('Special FX grid and export: %s', (PATH) => {
const NAME = PATH.split('/').pop()!;
const raw = readFileSync(`public/data/songs/special-fx-st/${PATH}`);
const bytes = new Uint8Array(raw);
const load = () => parseSpecialFXFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, NAME);

  it('recognises the driver tables', () => {
    const m = analyseSpecialFX(bytes);
    expect(m).not.toBeNull();
    expect(m!.voices).toBeGreaterThanOrEqual(3);
    expect(m!.subsongs).toBeGreaterThan(0);
    // Robocop 2's driver has no upper bound (bmi); the song table holds two entries before the pattern table.
    if (NAME === 'robocop2 river.doda') expect(m!.subsongs).toBe(2);
  });

  it('every track list and pattern encodes back to its file bytes and ends on its end command', () => {
    const layout = load().uadeVariableLayout!;
    const st = analyseSpecialFX(bytes)!.st;
    expect(layout.formatId).toBe('specialFX');
    expect(layout.numFilePatterns).toBeGreaterThan(0);
    layout.blockRows!.forEach((rows, i) => {
      const addr = layout.filePatternAddrs[i];
      const size = layout.filePatternSizes[i];
      expect(Array.from(encodeRobHubbardPattern(rows))).toEqual(Array.from(bytes.subarray(addr, addr + size)));
      // Amiga: $80. ST blocks are runs of the bytes the driver reads, so a block may end on any token: head over heels
      // track lists are one pattern number with no terminator, and newzealandstory voices jump into each other's lists.
      if (!st) expect(bytes[addr + size - 1]).toBe(0x80);
    });
  });

  it('note cells name note bytes', () => {
    const song = load();
    const nb = song.uadeVariableLayout!.noteBytes!;
    expect(nb.length).toBeGreaterThan(20);
    for (const n of nb) {
      expect(song.patterns[n.pattern].channels[n.channel].rows[n.row].note).toBe(n.note);
      expect(bytes[n.offset]).toBeLessThan(0x80);
    }
  });

  it('an unedited song exports byte-identical', async () => {
    const song = load();
    setGridBaseline(baselineOf(song.patterns));
    const r = await exportSpecialFX(song);
    expect(diffAt(r.data, bytes)).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it('an edited note changes only its note byte, through the export router, and reloads', async () => {
    const song = load();
    setGridBaseline(baselineOf(song.patterns));
    const nbs = song.uadeVariableLayout!.noteBytes!;
    // A byte played once, one semitone up still inside the grid.
    const x = nbs.find((y) => y.note < 96 && bytes[y.offset] < 0x7f && nbs.filter((z) => z.offset === y.offset).length === 1)!;
    expect(x).toBeDefined();
    song.patterns[x.pattern].channels[x.channel].rows[x.row].note = x.note + 1;
    const out = await exportNativeSong(song, {});
    expect(out).not.toBeNull();
    const data = out!.data instanceof Blob ? new Uint8Array(await out!.data.arrayBuffer()) : new Uint8Array(out!.data as unknown as Uint8Array);
    expect(diffAt(data, bytes)).toEqual([x.offset]);
    expect(data[x.offset]).toBe(bytes[x.offset] + 1);
    const re = parseSpecialFXFile(data.slice().buffer as ArrayBuffer, NAME);
    expect(re.patterns[x.pattern].channels[x.channel].rows[x.row].note).toBe(x.note + 1);
  });
});
