/**
 * PSMParser and CDFM67Parser wrote OpenMPT's own note number into the cell, 12
 * above the FT2 naming the rest of the pipeline uses for an S3M-family song
 * (mapNote, mapNoteToOpenMPT, readOpenMPTSampleConfig: grid 49 = OpenMPT C-5 =
 * sample at its own rate). Their instruments get the OpenMPT samples
 * (attachOpenMPTSamples), so every note shown and previewed was an octave high.
 * The native grid must name the notes libopenmpt's own conversion names, and the
 * Sampler must play them at the same rate.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { samplePlaybackRate } from '@engine/samplePlaybackRate';
import { shimOpenMptScriptTag } from '@lib/export/__tests__/openMptShim';

/** Highest note each instrument is written at. */
function topNotes(song: TrackerSong): Map<number, number> {
  const top = new Map<number, number>();
  for (const p of song.patterns) for (const c of p.channels) for (const r of c.rows) {
    if (r.instrument > 0 && r.note > 0 && r.note < 97) top.set(r.instrument, Math.max(top.get(r.instrument) ?? 0, r.note));
  }
  return top;
}

describe('PSM / C67 grid octave matches libopenmpt', () => {
  it.each([
    ['psm', 'Epic Pinball - Song 0 - Title.psm'],
    ['composer-670-cdfm', 'amnesia_credits.c67'],
  ])('%s/%s', async (dir, name) => {
    shimOpenMptScriptTag();
    const b = readFileSync(join(process.cwd(), 'public/data/songs', dir, name));
    const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
    const native = await parseModuleToSong(new File([b], name));
    const { parseWithOpenMPT } = await import('@lib/import/wasm/OpenMPTConverter');
    const omp = await parseWithOpenMPT(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, name);

    const nativeTop = topNotes(native);
    const ompTop = topNotes(omp);
    expect(nativeTop.size).toBeGreaterThan(0);
    expect(Object.fromEntries(nativeTop)).toEqual(Object.fromEntries(ompTop));
    for (const [id, note] of nativeTop) {
      const ni = native.instruments.find(i => i.id === id);
      const oi = omp.instruments.find(i => i.id === id);
      expect(samplePlaybackRate(ni, note)).toBeCloseTo(samplePlaybackRate(oi, note), 6);
    }
  }, 60000);
});
