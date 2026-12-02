/**
 * InStereo! 1.0 grid shows the typed instrument (docs/FORMAT_TYPED_NOTE_GRID.md): the instrument cell is the track line's
 * instrument byte. The position's sound transpose is play-time: the layout reports it through playInstrumentTranspose and
 * never bakes it into the cell, so an edit (byte-patch export or the live chip-RAM encoder) stores the typed number.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseInStereo1File } from '../InStereo1Parser';
import { writeEditsIntoInStereo1Module, exportInStereo1 } from '@/lib/export/InStereo1Exporter';

const F = 'public/data/songs/instereo!/fantasi8.is';
const s8 = (v: number) => (v << 24) >> 24;

describe('InStereo! 1.0 grid shows the typed instrument, not instrument + sound transpose', () => {
  it(`${F}: typed instrument in the grid, transpose in the layout, edits store the typed number`, async () => {
    const plain = parseInStereo1File(new Uint8Array(readFileSync(F)), 'fantasi8.is')!;
    // Every position's sound transpose +3, so the transpose is non-zero wherever an instrument is played.
    const raw = new Uint8Array(readFileSync(F));
    const positions = (raw[8] << 8) | raw[9];
    const posOff = plain.uadePatternLayout!.patternDataFileOffset - positions * 16;
    for (let i = 0; i < positions * 4; i++) raw[posOff + i * 4 + 2] = (raw[posOff + i * 4 + 2] + 3) & 0xFF;
    const song = parseInStereo1File(raw.slice(), 'fantasi8.is')!;
    const layout = song.uadePatternLayout!;

    let typed = 0;
    song.patterns.forEach((p, pi) => p.channels.forEach((c, ch) => {
      expect(layout.playInstrumentTranspose!(pi, 0, ch)).toBe(s8(plain.uadePatternLayout!.playInstrumentTranspose!(pi, 0, ch) + 3));
      c.rows.forEach((cell, row) => {
        const off = layout.getCellFileOffset!(pi, row, ch);
        const stored = layout.decodeCell!(raw.subarray(off, off + 4));
        if (stored.note <= 0 || stored.note >= 97) return;
        expect(cell.instrument, `pos ${pi} ch ${ch} row ${row}`).toBe(stored.instrument);
        expect(cell.instrument).toBe(plain.patterns[pi].channels[ch].rows[row].instrument);
        if (cell.instrument) typed++;
      });
    }));
    expect(typed, 'the song plays instruments').toBeGreaterThan(0);

    // Unedited: byte-exact.
    expect(Buffer.from(writeEditsIntoInStereo1Module(raw, song.patterns)!.bytes).equals(Buffer.from(raw))).toBe(true);

    // An instrument edit stores the typed number, not typed minus the sound transpose.
    const [pi, ch, row] = (() => {
      for (let p = 0; p < song.patterns.length; p++) for (let c = 0; c < 4; c++) {
        const r = song.patterns[p].channels[c].rows.findIndex((x) => x.instrument > 0 && x.note > 0 && x.note < 97);
        if (r >= 0) return [p, c, r];
      }
      throw new Error('no instrument cell');
    })();
    const want = song.patterns[pi].channels[ch].rows[row].instrument === 1 ? 2 : 1;
    const edited = song.patterns.map((p) => ({ ...p, channels: p.channels.map((c) => ({ ...c, rows: c.rows.slice() })) }));
    edited[pi].channels[ch].rows[row] = { ...edited[pi].channels[ch].rows[row], instrument: want };
    const back = parseInStereo1File(writeEditsIntoInStereo1Module(raw, edited)!.bytes, 'fantasi8.is')!;
    expect(back.patterns[pi].channels[ch].rows[row].instrument).toBe(want);
    expect(back.uadePatternLayout!.playInstrumentTranspose!(pi, 0, ch)).toBe(layout.playInstrumentTranspose!(pi, 0, ch));

    // The live chip-RAM encoder writes the typed instrument as the stored byte.
    expect(layout.encodeCell(edited[pi].channels[ch].rows[row])[1]).toBe(want);

    // The rebuild writer keeps the loaded sound transposes in the position list.
    const res = await exportInStereo1({ ...song, inStereo1FileData: undefined, uadeEditableFileData: undefined, nuadeFileData: undefined });
    const rebuilt = parseInStereo1File(new Uint8Array(await (res.data as Blob).arrayBuffer()), 'fantasi8.is')!;
    expect(rebuilt.uadePatternLayout!.playInstrumentTranspose!(pi, 0, ch)).toBe(layout.playInstrumentTranspose!(pi, 0, ch));
    expect(rebuilt.patterns[pi].channels[ch].rows.map((c) => c.instrument)).toEqual(song.patterns[pi].channels[ch].rows.map((c) => c.instrument));
  });
});
