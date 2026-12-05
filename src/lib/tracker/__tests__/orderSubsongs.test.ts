/**
 * Order-list subsongs, found as OpenMPT's GetLength does (Snd_fx.cpp: once the
 * walk loops, a new subsong starts at RowVisitor::GetFirstUnvisitedRow, and
 * rows stay visited across subsongs), and the song analysis walking from the
 * selected subsong's start.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { orderSubsongStarts, timeOrderPositions } from '../orderWalk';
import { loadCorpusSong } from '@/bridge/analysis/__tests__/classifierCorpus';
import { useFormatStore } from '@stores/useFormatStore';

const BOOKWORM = 'src/__tests__/fixtures/classifier-corpus/bookworm-skaven.it';
const M_MOD = 'public/data/songs/audio-sculpture/m.mod';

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
});
