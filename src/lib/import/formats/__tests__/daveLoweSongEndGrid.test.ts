/**
 * Dave Lowe / Dave Lowe New grid: a duration word with bit 15 set is the replayer's song-end marker
 * (Dave Lowe_v3.asm PatchC: `move.w (A1)+,D7; bpl OKi; bsr SongEndTest`), not 32768+ ticks. Counted as ticks it
 * made 455000-row patterns (beneath a steel sky intro). The volume-envelope command (effTyp 0x400) had no glyph in
 * the pattern renderers, so it showed as '?'.
 *
 * Invariant: no section play is longer than its longest real section, the end marker keeps its raw word for the
 * re-encode, and every effTyp in the grid has a renderer glyph and a full-English name.
 *
 * Fixtures: public/data/songs/dave-lowe/Dave Cummins/beneath a steel sky-intro.dl,
 * public/data/songs/dave-lowe-new/Dave Lowe/beneathasteelsky intro.dln.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseDaveLoweFile } from '../DaveLoweParser';
import { parseDaveLoweNewFile } from '../DaveLoweNewParser';
import { DL_EFFECT_GLYPH } from '../daveLoweEffectGlyphs';
import { describeEffectCell } from '@/utils/effectCellDescription';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const read = (rel: string) => {
  const f = readFileSync(resolve(process.cwd(), rel));
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer;
};

function check(song: TrackerSong): void {
  // the grid is 64-row slices of the shared timeline (daveLoweTimeline.ts); the longest real section of the intro is
  // 5410 one-tick rows (step 1): before the song-end fix it was 455000
  expect(Math.max(...song.patterns.map((p) => p.length))).toBe(64);
  const plays = song.uadeVariableLayout!.sectionTimeline!.plays.flat();
  expect(Math.max(...plays.map((pl) => pl.rows))).toBe(5410);
  const cells = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows));
  const ends = cells.filter((c) => c.dlRawDuration !== undefined);
  expect(ends.length).toBeGreaterThan(0);
  for (const c of ends) expect(c.dlRawDuration!).toBeGreaterThanOrEqual(0x8000);
  const effTyps = new Set(cells.map((c) => c.effTyp ?? 0).filter((t) => t > 0));
  expect(effTyps.size).toBeGreaterThan(0);
  for (const t of effTyps) {
    expect(DL_EFFECT_GLYPH[t]).toBeDefined();
    expect(describeEffectCell(t, 1)?.name).toBe('Volume Envelope');
  }
}

describe('Dave Lowe song-end marker and effect glyphs', () => {
  it('beneath a steel sky-intro.dl has sane pattern lengths', async () => {
    check(await parseDaveLoweFile(read('public/data/songs/dave-lowe/Dave Cummins/beneath a steel sky-intro.dl'), 'beneath a steel sky-intro.dl'));
  });
  it('beneathasteelsky intro.dln has sane pattern lengths', () => {
    check(parseDaveLoweNewFile(read('public/data/songs/dave-lowe-new/Dave Lowe/beneathasteelsky intro.dln'), 'beneathasteelsky intro.dln'));
  });
});
