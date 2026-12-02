/**
 * Synthesis and Digital Mugician grids show the typed note (owner rule 2026-12-01): each note cell is the
 * track line's note byte, as the native editor shows it. The position / voice transpose is a play-time
 * pitch change: the layout reports it through playTranspose and never bakes it into the cell.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseSynthesisFile } from '@/lib/import/formats/SynthesisParser';
import { parseDigitalMugicianFile } from '@/lib/import/formats/DigitalMugicianParser';

function expectTypedNotes(song: TrackerSong, bytes: Uint8Array): void {
  const layout = song.uadePatternLayout!;
  let compared = 0, transposed = 0;
  const mismatches: string[] = [];
  song.patterns.forEach((p, pi) => p.channels.forEach((c, ch) => c.rows.forEach((cell, row) => {
    const off = layout.getCellFileOffset!(pi, row, ch);
    if (off < 0 || off + 4 > bytes.length) return;
    const typed = layout.decodeCell!(bytes.subarray(off, off + 4)).note;
    if (typed <= 0 || typed >= 97) return;
    compared++;
    if ((layout.playTranspose?.(pi, row, ch) ?? 0) !== 0) transposed++;
    if (cell.note !== typed && mismatches.length < 5) mismatches.push(`pos ${pi} ch ${ch} row ${row}: grid ${cell.note}, typed ${typed}`);
  })));
  expect(compared, 'the song has notes').toBeGreaterThan(0);
  expect(mismatches, 'grid note = typed note').toEqual([]);
  expect(transposed, 'the song plays notes under a non-zero transpose').toBeGreaterThan(0);
}

// space_sound.syn is the only Synthesis song in the corpus and plays every position at note transpose 0,
// so the test sets voice 0's note transpose in every position to +2, as the Synthesis editor would.
describe('Synthesis space_sound.syn: the grid shows the typed note', () => {
  it('every note cell equals its stored track line note; the note transpose is play-time only', () => {
    const bytes = new Uint8Array(readFileSync('public/data/songs/synthesis/space_sound.syn'));
    const plain = parseSynthesisFile(bytes, 'space_sound.syn')!;
    // Positions (16 bytes each: per voice start row u16BE, sound transpose, note transpose) end where the
    // track lines start (T): find the T at which every position's start rows give the layout's cell offsets.
    const layout = plain.uadePatternLayout!;
    const nop = plain.patterns.length;
    const startAt = (t: number, p: number, v: number) => { const o = t - nop * 16 + p * 16 + v * 4; return (bytes[o] << 8) | bytes[o + 1]; };
    const lines = Array.from({ length: bytes.length }, (_, t) => t).filter((t) => t >= nop * 16 && plain.patterns.every((_, p) =>
      [0, 1, 2, 3].every((v) => t + startAt(t, p, v) * 4 === layout.getCellFileOffset!(p, 0, v))));
    expect(lines, 'position table located').toHaveLength(1);
    const posStart = lines[0] - nop * 16;
    const edited = bytes.slice();
    for (let p = 0; p < nop; p++) edited[posStart + p * 16 + 3] = 2;
    const song = parseSynthesisFile(edited, 'space_sound.syn')!;
    expect(song.uadePatternLayout!.playTranspose!(0, 0, 0)).toBe(2);
    expectTypedNotes(song, edited);
  });
});

// cockwise.mug is the corpus song that plays voices under a non-zero transpose (believe, flight, snickle play at 0).
describe.each(['digital-mugician-2/cockwise.mug'])('Digital Mugician %s: the grid shows the typed note', (name) => {
  it('every note cell equals its stored track note; the voice transpose is play-time only', async () => {
    const raw = readFileSync(`public/data/songs/${name}`);
    const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
    const song = await parseDigitalMugicianFile(buf, name);
    expectTypedNotes(song, new Uint8Array(buf));
  });
});
