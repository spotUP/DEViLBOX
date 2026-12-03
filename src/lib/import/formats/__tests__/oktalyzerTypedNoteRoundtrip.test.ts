/**
 * Oktalyzer typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed in the grid is written by the
 * exporter and reads back in its cell; every untouched cell reads back equal, and an unedited save is byte-exact.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseOktalyzerFile } from '@/lib/import/formats/OktalyzerParser';
import { exportOktalyzer } from '@/lib/export/OktalyzerExporter';

const raw = readFileSync('public/data/songs/oktalyzer/45.okta');
const load = (b: Uint8Array | Buffer) => parseOktalyzerFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, '45.okta');
const rows = (s: ReturnType<typeof load>) => s.patterns.map((p) => p.channels.map((c) => c.rows));

describe('Oktalyzer typed note round trip', () => {
  it('saves an unedited song byte-exact', () => {
    expect(new Uint8Array(exportOktalyzer(load(raw)))).toEqual(new Uint8Array(raw));
  });

  it('reloads a typed note in its cell and leaves every other cell', () => {
    const song = load(raw);
    const before = structuredClone(rows(song));
    let at: { p: number; ch: number; r: number } | null = null;
    song.patterns.forEach((pat, p) => pat.channels.forEach((c, ch) => c.rows.forEach((cell, r) => {
      if (!at && cell.note > 0 && cell.note !== 25) at = { p, ch, r };
    })));
    const e = at!;
    expect(e).not.toBeNull();
    song.patterns[e.p].channels[e.ch].rows[e.r].note = 25; // typed C-2 (Oktalyzer note index 13)
    const back = load(new Uint8Array(exportOktalyzer(song)));
    const got = rows(back);
    expect(got[e.p][e.ch][e.r].note).toBe(25);
    got[e.p][e.ch][e.r].note = before[e.p][e.ch][e.r].note;
    expect(got).toEqual(before);
  });
});
