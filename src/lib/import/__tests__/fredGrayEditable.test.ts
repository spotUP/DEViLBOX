/**
 * Fred Gray (eco.gray) is editable: the grid holds the note bytes nuade's replayer reads, an unedited export is
 * byte-identical, an edited note changes only its table byte and reloads as the new note.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseFredGrayFile } from '@/lib/import/formats/FredGrayParser';
import { exportFredGray } from '@/lib/export/FredGrayExporter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import { encodeStoredCell } from '@/engine/uade/UADEPatternEncoder';

const NAME = 'eco.gray';
const raw = readFileSync(`public/data/songs/fred-gray/${NAME}`);
const bytes = new Uint8Array(raw);
const load = async () => (await parseFredGrayFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, NAME))!;
const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);

describe('Fred Gray grid and export', () => {
  it('every cell with a place encodes back to its file byte, and the grid has notes', async () => {
    const song = await load();
    const layout = song.uadePatternLayout!;
    expect(layout.formatId).toBe('fredGray');
    let notes = 0;
    song.patterns.forEach((p, pat) => p.channels.forEach((c, ch) => c.rows.forEach((cell, row) => {
      const at = layout.getCellFileOffset!(pat, row, ch);
      if (at < 0) return;
      expect(encodeStoredCell(layout, pat, row, ch, cell, bytes.subarray(at, at + 1))?.[0]).toBe(bytes[at]);
      if (cell.note !== 0) notes++;
    })));
    expect(notes).toBeGreaterThan(0);
  });

  it('an unedited song exports byte-identical', async () => {
    const song = await load();
    setGridBaseline(baselineOf(song.patterns));
    const r = await exportFredGray(song);
    expect(diffAt(r.data, bytes)).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it('an edited note changes only its byte and reloads', async () => {
    const song = await load();
    setGridBaseline(baselineOf(song.patterns));
    const layout = song.uadePatternLayout!;
    let hit: { pat: number; ch: number; row: number; at: number; note: number } | null = null;
    song.patterns.forEach((p, pat) => p.channels.forEach((c, ch) => c.rows.forEach((cell, row) => {
      // A whole-byte cell (a nibble cell's byte also holds the vibrato row) whose note has room one semitone up.
      const at = layout.getCellFileOffset!(pat, row, ch);
      if (hit || cell.note === 0 || at < 0 || bytes[at] === 0 || bytes[at] >= 0x0f) return;
      hit = { pat, ch, row, at: layout.getCellFileOffset!(pat, row, ch), note: cell.note };
    })));
    expect(hit).not.toBeNull();
    const x = hit!;
    song.patterns[x.pat].channels[x.ch].rows[x.row].note = x.note + 1;
    const r = await exportFredGray(song);
    expect(diffAt(r.data, bytes)).toEqual([x.at]);
    const re = (await parseFredGrayFile(r.data.slice().buffer as ArrayBuffer, NAME))!;
    expect(re.patterns[x.pat].channels[x.ch].rows[x.row].note).toBe(x.note + 1);
  });

  it('a note typed on the other side of C-0 reloads as typed', async () => {
    const song = await load();
    const layout = song.uadePatternLayout!;
    let tried = 0;
    song.patterns.forEach((p, pat) => p.channels.forEach((c, ch) => c.rows.forEach((cell, row) => {
      if (layout.getCellFileOffset!(pat, row, ch) < 0 || cell.note === 0 || cell.note > 12) return;
      for (const typed of [-2, -1, 1, 2]) {
        const stored = layout.storeNote!(pat, row, ch, typed);
        if (!stored) continue;
        tried++;
        expect(layout.playedNote!(pat, row, ch, { ...cell, ...stored })).toBe(typed);
      }
    })));
    console.log('[fredGray low notes]', tried);
  });
});
