/**
 * Owner rule 2026-12-01 (docs/FORMAT_TYPED_NOTE_GRID.md): the grid shows the typed note. Delta Music 2 plays each
 * block under a per-track-entry transpose; that transpose is reported by the layout's playTranspose and never folded
 * into the cell, so every position that plays one block cell shows the same note.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseDeltaMusic2File } from '../DeltaMusic2Parser';

function ab(f: string): ArrayBuffer { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; }

// anthrox_intro.dm2 is not listed: every track entry's transpose byte is 0, so it cannot play a block under two
// transposes. asperity megademo 3.dm2 plays block 17 under transposes 0, 5 and 7 on channel 2.
const FILES = ['public/data/songs/delta-music-2/asperity megademo 3.dm2'];

describe('Delta Music 2 grid shows the typed block note, not the transposed pitch', () => {
  for (const f of FILES) {
    it(`${f}: one block cell shows one note at every transpose`, async () => {
      const song = parseDeltaMusic2File(new Uint8Array(ab(f)), f);
      const layout = song!.uadePatternLayout!;
      const seen = new Map<number, { note: number; transposes: Set<number> }>();
      song!.songPositions.forEach((p) => {
        song!.patterns[p].channels.forEach((chan, ch) => chan.rows.forEach((cell, row) => {
          if (!cell.note) return;
          const off = layout.getCellFileOffset!(p, row, ch);
          const t = layout.playTranspose!(p, row, ch);
          const at = seen.get(off);
          if (!at) { seen.set(off, { note: cell.note, transposes: new Set([t]) }); return; }
          expect(cell.note, `pos ${p} ch ${ch} row ${row}`).toBe(at.note);
          at.transposes.add(t);
        }));
      });
      const shared = [...seen.values()].filter((s) => s.transposes.size > 1).length;
      expect(shared, 'fixture must play a block cell under two transposes').toBeGreaterThan(0);
    });
  }
});
