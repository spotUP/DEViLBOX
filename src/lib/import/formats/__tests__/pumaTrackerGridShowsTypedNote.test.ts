/**
 * Owner rule 2026-12-01 (docs/FORMAT_TYPED_NOTE_GRID.md): the grid shows the typed note. A PumaTracker order entry
 * adds a note transpose to its pattern; the layout's playTranspose reports it and the cell keeps 12 + noteX2 / 2.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { parsePumaTrackerFile } from '../PumaTrackerParser';
import { exportPumaTrackerFile } from '@/lib/export/PumaTrackerExporter';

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

  it(`${F}: order entries that play the same tracks with the same transposes share one grid pattern`, async () => {
    const song = await parsePumaTrackerFile(ab(F), F);
    const raw = new Uint8Array(ab(F));
    const entry = (ord: number) => raw.slice(80 + ord * 14, 80 + ord * 14 + 13).join(',');
    expect(song.patterns.length, 'fixture must repeat an order entry').toBeLessThan(song.songPositions.length);
    const byPattern = new Map<number, string>();
    song.songPositions.forEach((p, ord) => {
      const at = byPattern.get(p);
      if (at === undefined) byPattern.set(p, entry(ord));
      else expect(entry(ord), `order ${ord} shares pattern ${p}`).toBe(at);
    });
    expect(new Set(byPattern.values()).size, 'equal entries map to one pattern').toBe(byPattern.size);
  });

  const DIR = 'public/data/songs/pumatracker';
  for (const name of readdirSync(DIR).filter((n) => n.endsWith('.puma'))) {
    it(`${name}: unedited load-export is byte-exact`, async () => {
      const buf = ab(`${DIR}/${name}`);
      const song = await parsePumaTrackerFile(buf, name);
      expect(Buffer.from(exportPumaTrackerFile(song)).equals(Buffer.from(new Uint8Array(buf)))).toBe(true);
    });
  }
});
