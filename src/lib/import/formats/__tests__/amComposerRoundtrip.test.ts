/**
 * AM-Composer (.amc): the grid is one row per step of the four note streams (AmComposerParser.ts).
 * Unedited export is byte-identical; an edited note rewrites its period; a typed note adds an entry and moves every
 * offset behind the note streams; a cleared note removes its entry.
 * Fixtures: public/data/songs/amc (real modules). Unverified by ear.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseAmComposerFile, readAmComposer } from '../AmComposerParser';
import { exportAmComposer } from '@/lib/export/AmComposerExporter';
import { noteToPeriod } from '@/lib/amiga/periodNotes';

function load(file: string) {
  const b = readFileSync(join(process.cwd(), 'public/data/songs/amc', file));
  const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const song = parseAmComposerFile(ab, file);
  if (!song) throw new Error(`${file}: not parsed`);
  return { raw: new Uint8Array(ab), song };
}
const cellAt = (song: ReturnType<typeof load>['song'], ch: number, step: number) => song.patterns[Math.floor(step / 64)].channels[ch].rows[step % 64];

describe('AM-Composer step grid', () => {
  it.each(['krymini jingle 1.amc', 'krymini title.amc'])('%s exports byte-exact when unedited', async (file) => {
    const { raw, song } = load(file);
    expect(song.patterns.reduce((n, p) => n + p.length, 0)).toBe(readAmComposer(raw)!.steps);
    const out = await exportAmComposer(song);
    expect(out.warnings).toEqual([]);
    expect(Buffer.from(out.data).equals(Buffer.from(raw))).toBe(true);
  });

  it('writes an edited note, a typed note and a cleared note, and the saved module loads as edited', async () => {
    const { raw, song } = load('krymini jingle 1.amc');
    const before = readAmComposer(raw)!;
    const [first, second] = before.notes[0];
    expect(cellAt(song, 0, first.step).note).toBeGreaterThan(0);
    const empty = first.step + 1;
    expect(cellAt(song, 0, empty).note).toBe(0);

    const edited = cellAt(song, 0, first.step).note + 2;
    cellAt(song, 0, first.step).note = edited;
    Object.assign(cellAt(song, 0, empty), { note: 25, instrument: 2 });
    Object.assign(cellAt(song, 0, second.step), { note: 0, instrument: 0, volume: 0 });

    const out = await exportAmComposer(song);
    expect(out.warnings).toEqual([]);
    // one entry added, one removed: same size, but the streams moved inside
    expect(out.data.length).toBe(raw.length);
    const after = readAmComposer(out.data)!;
    expect(after.notes[0].slice(0, 2)).toEqual([
      { ...first, period: noteToPeriod(edited) },
      { step: empty, instrument: 2, volume: 64, period: noteToPeriod(25) },
    ]);
    expect(after.notes[0].length).toBe(before.notes[0].length);
    expect(after.notes[0][2]).toEqual(before.notes[0][2]);
    expect(after.notes.slice(1)).toEqual(before.notes.slice(1));

    const reloaded = parseAmComposerFile(out.data.buffer.slice(0) as ArrayBuffer, 'x.amc')!;
    expect(cellAt(reloaded, 0, first.step).note).toBe(edited);
    expect(cellAt(reloaded, 0, empty)).toMatchObject({ note: 25, instrument: 2 });
    expect(cellAt(reloaded, 0, second.step).note).toBe(0);
  });

  it('moves the effect streams and samples when the note streams grow', async () => {
    const { raw, song } = load('krymini jingle 1.amc');
    const before = readAmComposer(raw)!;
    const empty = before.notes[0][0].step + 1;
    Object.assign(cellAt(song, 0, empty), { note: 25, instrument: 1 });
    const out = await exportAmComposer(song);
    expect(out.data.length).toBe(raw.length + 6);
    const u32 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset).getUint32(o);
    for (const o of [0x14, 0x28, 0x2c, 0x30, 0x34, 0x48, 0x58, 0x68]) expect(u32(out.data, o)).toBe(u32(raw, o) + 6);
    // the "no loop" offset points into the header ($3C), in front of the streams: it stays
    expect(u32(out.data, 0x4e)).toBe(u32(raw, 0x4e));
    const sample = u32(raw, 0x48);
    expect(Buffer.from(out.data.subarray(sample + 6)).equals(Buffer.from(raw.subarray(sample)))).toBe(true);
  });
});
