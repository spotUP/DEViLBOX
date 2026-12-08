/**
 * Order-list subsongs, found as OpenMPT's GetLength does (Snd_fx.cpp: once the
 * walk loops, a new subsong starts at RowVisitor::GetFirstUnvisitedRow, and
 * rows stay visited across subsongs), and the song analysis walking from the
 * selected subsong's start.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { orderSubsongLoopStart, orderSubsongStarts, timeOrderPositions } from '../orderWalk';
import { useTrackerStore } from '@stores/useTrackerStore';
import { loadCorpusSong } from '@/bridge/analysis/__tests__/classifierCorpus';
import { useFormatStore } from '@stores/useFormatStore';

const BOOKWORM = 'src/__tests__/fixtures/classifier-corpus/bookworm-skaven.it';
const M_MOD = 'public/data/songs/audio-sculpture/Forni/m.mod';

describe('order-list subsongs', () => {
  afterEach(() => useFormatStore.setState({ orderSubsongs: null }));

  it('bookworm: the sections the importer joined after "+++" separators are subsongs', async () => {
    const song = await loadCorpusSong(BOOKWORM);
    expect(orderSubsongStarts(song)).toEqual([0, 26, 35, 48, 50, 54, 55, 57]);
  });

  it('m.mod: B00 ends the main song at position 10; positions 11-36 hold six more', async () => {
    const song = await loadCorpusSong(M_MOD);
    expect(timeOrderPositions(song).positions.map((p) => p.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    // Position 11 (pattern 9) jumps to itself with B0B: a one-pattern subsong.
    expect(orderSubsongStarts(song)).toEqual([0, 11, 12, 13, 30, 31, 36]);
    expect(timeOrderPositions(song, { startPos: 11 }).positions.map((p) => p.index)).toEqual([11]);
  });

  it('m.mod: the analysis walks the selected subsong, not position 0', async () => {
    const { analyzeSong } = await import('@/bridge/analysis/songAnalyzer');
    const song = await loadCorpusSong(M_MOD);
    const instruments = new Map(song.instruments.map((i) => [i.id, i]));
    const main = analyzeSong(song.patterns, song.songPositions, instruments);
    expect(Math.max(...main.onsets.map((o) => o.orderIndex))).toBeLessThanOrEqual(10);
    useFormatStore.setState({ orderSubsongs: { starts: orderSubsongStarts(song), current: 3 } });
    const sub = analyzeSong(song.patterns, song.songPositions, instruments);
    expect(sub).not.toBe(main); // the start is in the cache key
    expect(sub.onsets.length).toBeGreaterThan(0);
    expect(Math.min(...sub.onsets.map((o) => o.orderIndex))).toBeGreaterThanOrEqual(13);
  });

  it('m.mod subsong 2 loops back to order 11 at song end, not to the restart position', async () => {
    const song = await loadCorpusSong(M_MOD);
    const starts = orderSubsongStarts(song);
    expect(orderSubsongLoopStart({ starts, current: 1 }, song.songLength)).toBe(11);
    expect(orderSubsongLoopStart({ starts, current: 6 }, song.songLength)).toBe(36);
    // subsong 1 or no subsongs keep the song's own restart position
    expect(orderSubsongLoopStart({ starts, current: 0 }, song.songLength)).toBeUndefined();
    expect(orderSubsongLoopStart(null, song.songLength)).toBeUndefined();
    // a start past the song length is never a loop target
    expect(orderSubsongLoopStart({ starts: [0, 99], current: 1 }, 40)).toBeUndefined();
  });

  it('m.mod: the starts follow order-list and Bxx edits, not the load, and the selected subsong stays', async () => {
    const song = await loadCorpusSong(M_MOD);
    const starts = () => useFormatStore.getState().orderSubsongs?.starts;
    useTrackerStore.setState({ patterns: song.patterns, patternOrder: song.songPositions });
    expect(starts()).toEqual([0, 11, 12, 13, 30, 31, 36]);
    useFormatStore.setState({ orderSubsongs: { starts: starts()!, current: 3 } });

    // Order edit: the order cut after position 31 drops the last subsong; subsong 4 stays selected.
    useTrackerStore.setState({ patternOrder: song.songPositions.slice(0, 31) });
    expect(starts()).toEqual([0, 11, 12, 13, 30]);
    expect(useFormatStore.getState().orderSubsongs?.current).toBe(3);

    // Pattern edit: B00 on row 0 of position 1 ends the main song there, so position 2 starts a subsong.
    const pi = song.songPositions[1];
    const p = song.patterns[pi];
    const rows = p.channels[0].rows.map((c, r) => (r === 0 ? { ...c, effTyp: 0xB, eff: 0 } : c));
    const patterns = song.patterns.map((q, i) => (i === pi ? { ...q, channels: [{ ...q.channels[0], rows }, ...q.channels.slice(1)] } : q));
    useTrackerStore.setState({ patterns });
    expect(starts()?.[1]).toBe(2);
  });
});
