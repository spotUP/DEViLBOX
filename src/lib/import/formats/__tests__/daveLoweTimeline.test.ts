/**
 * Dave Lowe / Dave Lowe New grid: one shared tick timeline for all four channels (daveLoweTimeline.ts).
 * The replayer walks each channel's position list on its own. The old parsers built pattern i from entry i of
 * every channel and padded the shorter ones, so a grid row was not audio time (afterburner.dl: 18088 padding
 * cells of 28804).
 *
 * Invariant: every channel's section plays are laid end to end from row 0, a non-stopped channel covers the whole
 * timeline, the grid has no padding cells, and no pattern slice is longer than DL_SLICE_ROWS.
 *
 * Fixtures: public/data/songs/dave-lowe/Dave Lowe/afterburner.dl,
 * public/data/songs/dave-lowe-new/Dave Lowe/m-bison.dln, public/data/songs/dave-lowe-new/Dave Lowe/beneathasteelsky 01.dln.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseDaveLoweFile } from '../DaveLoweParser';
import { parseDaveLoweNewFile } from '../DaveLoweNewParser';
import { buildDaveLoweTimeline, dlPlayAt, DL_SLICE_ROWS } from '../daveLoweTimeline';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const read = (rel: string) => {
  const f = readFileSync(resolve(process.cwd(), rel));
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer;
};

const cell = (note: number) => ({ note, instrument: 0, volume: 0, effTyp: 0, eff: 0 });

function check(song: TrackerSong): void {
  const tl = song.uadeVariableLayout!.sectionTimeline!;
  const length = song.patterns.reduce((n, p) => n + p.length, 0);
  for (const p of song.patterns) expect(p.length).toBeLessThanOrEqual(DL_SLICE_ROWS);
  const cells = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows));
  expect(cells.filter((c) => c.dlPadding).length).toBe(0);
  tl.plays.forEach((plays, ch) => {
    let at = 0;
    for (const pl of plays) {
      expect(pl.start).toBe(at);
      at += pl.rows;
    }
    // a channel that never stops loops until the longest single pass ends
    const last = plays[plays.length - 1];
    if (plays.length > 0 && at < length) expect(dlPlayAt(tl, Math.floor((at - 1) / tl.sliceRows), (at - 1) % tl.sliceRows, ch)).toBe(plays.length - 1);
    if (last && at >= length) expect(last.start).toBeLessThan(length);
  });
}

describe('Dave Lowe shared tick timeline', () => {
  it('loops the shorter channel and lays plays end to end', () => {
    const { patterns, timeline } = buildDaveLoweTimeline([[0], [1]], [[cell(1), cell(2), cell(3)], [cell(4), cell(5), cell(6), cell(7), cell(8)]], [false, false], undefined);
    expect(patterns.length).toBe(1);
    expect(patterns[0].length).toBe(5);
    expect(timeline.plays[0]).toEqual([{ fp: 0, start: 0, rows: 3 }, { fp: 0, start: 3, rows: 3 }]);
    expect(patterns[0].channels[0].rows.map((r) => r.note)).toEqual([1, 2, 3, 1, 2]);
    expect(dlPlayAt(timeline, 0, 4, 0)).toBe(1);
  });
  it('a stopping section ends its channel with empty, non-editable cells', () => {
    const { patterns, timeline } = buildDaveLoweTimeline([[0], [1]], [[cell(1), cell(2)], [cell(4), cell(5), cell(6), cell(7)]], [true, false], undefined);
    expect(patterns[0].channels[0].rows.map((r) => r.note)).toEqual([1, 2, 0, 0]);
    expect(dlPlayAt(timeline, 0, 3, 0)).toBe(-1);
  });
  it('afterburner.dl has no padding rows', async () => {
    check(await parseDaveLoweFile(read('public/data/songs/dave-lowe/Dave Lowe/afterburner.dl'), 'afterburner.dl'));
  });
  it('m-bison.dln has no padding rows', () => {
    check(parseDaveLoweNewFile(read('public/data/songs/dave-lowe-new/Dave Lowe/m-bison.dln'), 'm-bison.dln'));
  });
  it('beneathasteelsky 01.dln has no padding rows', () => {
    check(parseDaveLoweNewFile(read('public/data/songs/dave-lowe-new/Dave Lowe/beneathasteelsky 01.dln'), 'beneathasteelsky 01.dln'));
  });
});
