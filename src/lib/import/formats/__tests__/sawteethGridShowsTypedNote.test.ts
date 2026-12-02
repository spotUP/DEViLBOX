/**
 * Owner rule 2026-12-01 (docs/FORMAT_TYPED_NOTE_GRID.md): the grid shows the typed note. A Sawteeth channel step adds
 * its transp to the part's notes at play time (kept in sawteethStored); the grid cell holds the part step's note.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseSawteethFile, sawteethGridLayout, type SawteethStored } from '../SawteethParser';

const FILES = ['public/data/songs/sawteeth/okolaNUKE.st', 'public/data/songs/sawteeth/TEST-all-effects-okolaNUKE.st'];

describe('Sawteeth grid shows the typed part note, not the transposed pitch', () => {
  it('every note cell holds its part step note; a fixture carries a non-zero transp', () => {
    let transposed = 0;
    for (const f of FILES) {
      const song = parseSawteethFile(new Uint8Array(readFileSync(f)), f)!;
      const st = (song as unknown as { sawteethStored: SawteethStored }).sawteethStored;
      const grid = sawteethGridLayout(st.channels, st.parts);
      st.channels.forEach((chInfo, ch) => {
        const flat = song.patterns.flatMap((p) => p.channels[ch]?.rows ?? []);
        flat.forEach((cell, k) => {
          if (!cell.note || cell.note > 96) return;
          const src = grid.rows[ch][k];
          expect(src, `${f} ch ${ch} row ${k}`).toBeTruthy();
          const typed = st.parts[src!.partIdx].steps[src!.row].note;
          expect(cell.note, `${f} ch ${ch} row ${k}`).toBe(Math.max(1, Math.min(96, typed)));
          if (chInfo.steps[src!.si].transp) transposed++;
        });
      });
    }
    expect(transposed, 'fixtures must carry a non-zero step transp on a note').toBeGreaterThan(0);
  });
});
