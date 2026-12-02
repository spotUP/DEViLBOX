/**
 * Owner rule 2026-12-01 (docs/FORMAT_TYPED_NOTE_GRID.md): the grid shows the typed note. A PumaTracker order entry
 * adds a note transpose to its pattern; the layout's playTranspose reports it and the cell keeps 12 + noteX2 / 2.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parsePumaTrackerFile } from '../PumaTrackerParser';

function ab(f: string): ArrayBuffer { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; }

// Not liquid kids - lv1a.puma: every order entry's noteTranspose byte is 0. st-castle.puma (Modland, Pumatracker/-
// unknown) carries 23 non-zero order note transposes.
const F = 'public/data/songs/pumatracker/st-castle.puma';

describe('PumaTracker grid shows the typed note, not the transposed pitch', () => {
  it(`${F}: one file pattern shows the same notes under every order transpose`, async () => {
    const song = await parsePumaTrackerFile(ab(F), F);
    const layout = song.uadeVariableLayout!;
    const byFile = new Map<number, { notes: string; transposes: Set<number> }>();
    let transposed = 0;
    song.patterns.forEach((pat, p) => pat.channels.forEach((chan, ch) => {
      const fp = layout.trackMap[p]?.[ch];
      if (fp == null || fp < 0) return;
      const t = layout.playTranspose!(p, 0, ch);
      const notes = chan.rows.map((c) => c.note).join(',');
      if (t && /[1-9]/.test(notes)) transposed++;
      const at = byFile.get(fp);
      if (!at) { byFile.set(fp, { notes, transposes: new Set([t]) }); return; }
      expect(notes, `order ${p} ch ${ch}`).toBe(at.notes);
      at.transposes.add(t);
    }));
    expect(transposed, 'fixture must carry a non-zero note transpose on a note').toBeGreaterThan(0);
  });
});
