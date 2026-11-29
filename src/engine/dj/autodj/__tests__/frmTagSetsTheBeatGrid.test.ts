/**
 * P4-FRM (PT-1210 port): a `!FRMnn` tag in MOD sample 31's name gives frames
 * per beat. It reaches the deck through moduleBeatGrid / songRowsPerBeat, the
 * grid applyAnalysisToDeck writes. No real tagged MOD exists in the repo, so
 * the fixture is a synthetic TrackerSong (instrument id 31 holds the name).
 */
import { describe, it, expect } from 'vitest';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell } from '@/types/tracker';
import { moduleBeatGrid, musicalBpm, songRowsPerBeat, frmFramesPerBeat } from '../moduleBeatGrid';
import { rowSeconds } from '../trackerMixAnalysis';

const cell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
const pat = (id: string): Pattern => ({
  id, name: id, length: 64,
  channels: [{ id: 'c0', name: 'c0', rows: Array.from({ length: 64 }, cell), muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: 1, color: null }],
}) as unknown as Pattern;
const song = (name31: string): TrackerSong => ({
  name: 't', format: 'MOD', patterns: [pat('a'), pat('b')], instruments: [{ id: 31, name: name31 }],
  songPositions: [0, 1, 0, 1], songLength: 4, restartPosition: 0, numChannels: 1, initialSpeed: 6, initialBPM: 125,
}) as unknown as TrackerSong;

describe('!FRM tag in sample 31', () => {
  it('reads two digits after the tag', () => {
    expect(frmFramesPerBeat(song('!FRM32 beat'))).toBe(32);
    expect(frmFramesPerBeat(song('!FRM'))).toBeNull();
    expect(frmFramesPerBeat(song('!FRM00'))).toBeNull();
    expect(frmFramesPerBeat(song('kick !FRM32'))).toBeNull();
  });

  it('48 frames at speed 6 is 8 rows a beat, 62.5 BPM', () => {
    const s = song('!FRM48');
    expect(songRowsPerBeat(s).rowsPerBeat).toBe(8);
    expect(musicalBpm(6, 125, 8)).toBeCloseTo(62.5, 6);
    const g = moduleBeatGrid(s, 4 * 64 * rowSeconds(6, 125));
    expect(g).not.toBeNull();
    expect(g!.bpm).toBeCloseTo(62.5, 1);
  });

  it('without the tag the convention (4 rows, 125 BPM) stands', () => {
    expect(songRowsPerBeat(song('plain')).rowsPerBeat).toBe(4);
  });
});
