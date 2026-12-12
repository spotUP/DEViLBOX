/**
 * EXPORT-DRIFT: a loaded song exports a file that re-imports to the same grid.
 * .adl (Westwood, OPL-captured grid of 170 patterns): unedited it exports the loaded file, never a RAD v1 that drops patterns.
 * .mid: parses in Node (@tonejs/midi inlined in vite.config test deps) and its MIDI export re-imports to the same notes.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { extractAdPlugPatterns, invalidateAdPlugModule } from '@/lib/import/formats/AdPlugWasmExtractor';
import { importMIDIFile } from '@/lib/import/MIDIImporter';
import { exportSongToMIDI } from '../midiExport';
import { exportNativeSong } from '../nativeExportRouter';
import { exportToRAD } from '../AdPlugExporter';
import { normalizeExport } from './exporterHarness.shared';
import type { Pattern } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const root = path.resolve(__dirname, '../../../..');
function bytes(rel: string): ArrayBuffer {
  const b = readFileSync(path.join(root, rel));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}
const grid = (pats: Pattern[], order: number[]) => order.map((p) => pats[p].channels.map((c) => c.rows.map((r) => [r.note, r.instrument, r.effTyp, r.eff].join(',')).join(' ')).join('|'));

describe('export drift round trip', () => {
  beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', async (url: string) => {
      const file = path.join(root, 'public', url.split('?')[0]);
      return new Response(readFileSync(file), { headers: { 'Content-Type': file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' } });
    });
  });
  afterAll(() => { invalidateAdPlugModule(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('.adl exports the loaded song and re-imports to the same grid', async () => {
    const rel = 'public/data/songs/ad-lib/ADL/Frank Klepacki/dune ii - 00.adl';
    const song = (await extractAdPlugPatterns(bytes(rel), path.basename(rel))) as TrackerSong;
    expect(song.patterns.length).toBeGreaterThan(32);
    const r = (await exportNativeSong(song))!;
    const out = await normalizeExport(r);
    expect([r.filename, out.length]).toEqual([path.basename(rel), 14473]);
    const back = (await extractAdPlugPatterns(out.buffer.slice(0) as ArrayBuffer, r.filename)) as TrackerSong;
    expect(grid(back.patterns, back.songPositions)).toEqual(grid(song.patterns, song.songPositions));
    // the RAD v1 conversion (used for edited grids) refuses a song it cannot hold instead of dropping patterns
    expect(() => exportToRAD(song)).toThrow(/RAD v1 cannot hold/);
  }, 120_000);

  it('.mid parses in Node and its MIDI export re-imports to the same grid', async () => {
    const rel = 'public/data/songs/midi/303_pattern_1.mid';
    const a = await importMIDIFile(new File([bytes(rel)], path.basename(rel)));
    const order = a.patterns.map((_, i) => i);
    expect(grid(a.patterns, order).join('').match(/[1-9]\d*,/)).not.toBeNull();
    const mid = exportSongToMIDI(a.patterns, a.patterns.map((p) => p.id), a.bpm, [4, 4], []);
    const b = await importMIDIFile(new File([mid.slice().buffer as ArrayBuffer], 'back.mid'));
    const notes = (pats: Pattern[]) => pats.flatMap((p) => p.channels.flatMap((c) => c.rows.map((x) => x.note))).filter((n) => n > 0 && n < 97);
    expect(notes(b.patterns)).toEqual(notes(a.patterns));
  }, 60_000);
});
