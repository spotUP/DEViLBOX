/**
 * Owner rule 2026-12-01: the grid shows what Future Composer's pattern editor shows: the TYPED pattern note.
 * The sequence transpose (and the freq-macro transpose) stay in their own data and are applied at play time by the
 * FutureComposer WASM. Before the fix the parser put the simulated sounded pitch (note + both transposes) in the cell.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseFCFile } from '../FCParser';
import { exportFC } from '@/lib/export/FCExporter';

const FILES = [
  'public/data/songs/future-composer-1.3/adept.smod',
  'public/data/songs/future-composer-1.4/anthrox.fc',
  'public/data/songs/future-composer-1.4/starglide1.fc',
];

describe('Future Composer grid shows the typed pattern note, not the transposed pitch', () => {
  for (const f of FILES) {
    it(`${f}: every triggered cell holds the typed note and save is byte-exact`, () => {
      const b = readFileSync(f);
      const bytes = new Uint8Array(b);
      const song = parseFCFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, f);
      const layout = song.uadePatternLayout!;
      const isFC14 = String.fromCharCode(...bytes.subarray(0, 4)) === 'FC14';
      const seqBase = isFC14 ? 0xB4 : 0x64; // after the header, 10 sample defs and (FC14) 80 wave lengths
      let checked = 0;
      let transposed = 0;
      song.patterns.forEach((pat, p) => {
        for (let ch = 0; ch < 4; ch++) {
          const seqTranspose = (bytes[seqBase + p * 13 + ch * 3 + 1] << 24) >> 24;
          pat.channels[ch].rows.forEach((cell, r) => {
            if (cell.note < 1 || cell.note > 96) return;
            const typed = bytes[layout.getCellFileOffset!(p, r, ch)] & 0x7F;
            if (typed < 1 || typed > 72) return;
            checked++;
            if (seqTranspose) transposed++;
            expect(cell.note, `pos ${p} ch ${ch} row ${r}`).toBe(typed + 13);
          });
        }
      });
      expect(checked).toBeGreaterThan(0);
      expect(transposed, 'fixture must carry a non-zero sequence transpose on a note').toBeGreaterThan(0);
      const out = new Uint8Array(exportFC(song));
      expect(out.length).toBe(bytes.length);
      expect(Buffer.from(out).equals(Buffer.from(bytes))).toBe(true);
    });
  }
});
