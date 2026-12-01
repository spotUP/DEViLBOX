/**
 * OctaMED grid = the note the composer typed (as OctaMED's editor shows it), not the note heard. med.sadman (MMD1)
 * has six instruments with a nonzero strans: the grid must ignore it, the pitch rule (medNotePitch + medSoundedNote)
 * adds it, and save must write the typed note back with the module's strans / playtransp bytes untouched.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseMEDFile, medNotePitch, MED_NOTE_BASE_TRANSPOSE } from '../formats/MEDParser';
import { medSoundedNote } from '../formats/medSoundedNote';
import { exportMED } from '@/lib/export/MEDExporter';

const bytes = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/octamed-mmd0/med.sadman')));
const load = () => parseMEDFile(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, 'med.sadman');

describe('OctaMED grid shows typed notes and saves them losslessly (med.sadman, strans != 0)', () => {
  it('grid note = stored note + base on strans instruments; the pitch rule adds strans', () => {
    const song = load();
    const layout = song.uadePatternLayout!;
    const pitch = medNotePitch(bytes);
    let checked = 0;
    song.patterns.forEach((pat, p) => pat.channels.forEach((chan, ch) => chan.rows.forEach((cell, row) => {
      const off = layout.getCellFileOffset!(p, row, ch);
      const raw = bytes[off];
      if (raw === 0 || raw === 0x80) return;
      expect(cell.note).toBe((raw & 0x7F) + MED_NOTE_BASE_TRANSPOSE);
      const strans = cell.instrument ? pitch(cell.instrument).strans : 0;
      if (strans !== 0) {
        expect(medSoundedNote(cell.note, { ...pitch(cell.instrument), folds: false })).toBe(cell.note + strans);
        checked++;
      }
    })));
    expect(checked).toBeGreaterThan(0);
  });

  it('save of the unedited song is the file byte for byte; an edited note writes the typed note', () => {
    expect(new Uint8Array(exportMED(load()))).toEqual(bytes);

    const song = load();
    const layout = song.uadePatternLayout!;
    const pitch = medNotePitch(bytes);
    const edits: { off: number; raw: number }[] = [];
    song.patterns.some((pat, p) => pat.channels.some((chan, ch) => chan.rows.some((cell, row) => {
      if (!(cell.note > 0 && cell.note < 96 && cell.instrument && pitch(cell.instrument).strans !== 0)) return false;
      cell.note += 1;
      const off = layout.getCellFileOffset!(p, row, ch);
      edits.push({ off, raw: bytes[off] });
      return true;
    })));
    expect(edits.length).toBe(1);
    const { off, raw } = edits[0];
    const out = new Uint8Array(exportMED(song));
    expect(out[off]).toBe(raw + 1);
    // playtransp and every strans byte stay as loaded.
    const so = ((bytes[8] << 24) | (bytes[9] << 16) | (bytes[10] << 8) | bytes[11]) >>> 0;
    expect(out[so + 504 + 262]).toBe(bytes[so + 504 + 262]);
    for (let i = 0; i < 63; i++) expect(out[so + i * 8 + 7]).toBe(bytes[so + i * 8 + 7]);
  });
});
