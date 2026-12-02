/**
 * Sonic Arranger grid shows the typed note (owner rule 2026-12-01): the note cell is the track line's note byte,
 * as the Sonic Arranger editor shows it. The position's note transpose is a play-time pitch change: the layout
 * reports it through playTranspose and never bakes it into the cell.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseSonicArrangerFile } from '@/lib/import/formats/SonicArrangerParser';

describe.each(['almighty.sa', 'mega end.sa'])('Sonic Arranger %s: the grid shows the typed note', (name) => {
  it('every note cell equals its stored track line note; the transpose is play-time only', async () => {
    const raw = readFileSync(`public/data/songs/sonic-arranger/${name}`);
    const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
    const song = await parseSonicArrangerFile(buf, name);
    const layout = song.uadePatternLayout!;
    const bytes = new Uint8Array(buf);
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
    expect(transposed, 'the song plays notes under a non-zero note transpose').toBeGreaterThan(0);
  });
});
