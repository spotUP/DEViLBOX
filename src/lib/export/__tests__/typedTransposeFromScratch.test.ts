/**
 * Typed grids keep the position note transposes in the layout's playTranspose, so a from-scratch export (no loaded module
 * bytes) must write them back. Real corpus songs: import, drop the loaded bytes, export, re-import, transposes equal.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseInStereo1File } from '@/lib/import/formats/InStereo1Parser';
import { parseInStereo2File } from '@/lib/import/formats/InStereo2Parser';
import { parsePumaTrackerFile } from '@/lib/import/formats/PumaTrackerParser';
import { exportInStereo1 } from '@/lib/export/InStereo1Exporter';
import { exportInStereo2 } from '@/lib/export/InStereo2Exporter';
import { exportPumaTrackerFile } from '@/lib/export/PumaTrackerExporter';

const bytesOf = (p: string) => new Uint8Array(readFileSync(p));
const abOf = (p: string) => { const b = bytesOf(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const fromBlob = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

/** Transposes in song order: one per (position, channel) as the player applies them. */
function transposes(song: TrackerSong): number[] {
  const fn = song.uadePatternLayout?.playTranspose ?? song.uadeVariableLayout?.playTranspose;
  return song.songPositions.flatMap((p) => [0, 1, 2, 3].map((ch) => fn?.(p, 0, ch) ?? 0));
}

const nonZero = { is2: false, puma: false };

describe('from-scratch export keeps the note transposes', () => {
  it('InStereo! 1.0 fantasi8.is', async () => {
    const song = parseInStereo1File(bytesOf('public/data/songs/instereo!/fantasi8.is'), 'fantasi8.is')!;
    const before = transposes(song);
    expect(before.some((t) => t !== 0)).toBe(true);
    delete song.inStereo1FileData; delete song.uadeEditableFileData; delete song.nuadeFileData;
    const out = await exportInStereo1(song);
    const again = parseInStereo1File(await fromBlob(out.data), 'x.is')!;
    expect(transposes(again)).toEqual(before);
  });

  for (const f of ['spaceflight.is20', 'stereo_feeling.is20']) {
    it(`InStereo! 2.0 ${f}`, async () => {
      const song = parseInStereo2File(bytesOf(`public/data/songs/instereo!-2.0/${f}`), f)!;
      const before = transposes(song);
      nonZero.is2 ||= before.some((t) => t !== 0);
      delete song.inStereo2FileData;
      const out = await exportInStereo2(song);
      const again = parseInStereo2File(await fromBlob(out.data), 'x.is20')!;
      // Row 0 stands for the whole track: a line with disableNoteTranspose is not stored by the from-scratch writer.
      expect(transposes(again)).toEqual(before);
    });
  }

  for (const f of ['liquid kids - lv1a.puma', 'st-castle.puma']) {
    it(`PumaTracker ${f}`, async () => {
      const song = await parsePumaTrackerFile(abOf(`public/data/songs/pumatracker/${f}`), f);
      const before = transposes(song);
      nonZero.puma ||= before.some((t) => t !== 0);
      // A layout id the byte patcher does not accept forces the rebuild path; playTranspose stays.
      song.uadeVariableLayout = { ...song.uadeVariableLayout!, formatId: 'rebuild' } as never;
      const out = exportPumaTrackerFile(song);
      const again = await parsePumaTrackerFile(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer, f);
      expect(transposes(again)).toEqual(before);
    });
  }

  it('the corpus songs really carry non-zero transposes (the checks above are not vacuous)', () => {
    expect(nonZero).toEqual({ is2: true, puma: true });
  });
});
