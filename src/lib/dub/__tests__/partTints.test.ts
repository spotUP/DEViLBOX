import { describe, it, expect } from 'vitest';
import type { PartKind, PartNote, SongPart, SongParts } from '@/bridge/analysis/songParts';
import { partTintsByPattern } from '../partTints';
import { dubPartIndex } from '@/constants/dubPartColors';

function part(kind: PartKind, notes: PartNote[]): SongPart {
  return { kind, instruments: [], channels: [], notes, byPosition: new Map() };
}
const note = (position: number, row: number, channel: number, instrument: number, lengthRows = 1): PartNote =>
  ({ position, row, channel, instrument, lengthRows });

describe('partTintsByPattern', () => {
  it('colours per note, so one instrument changing channel and one channel shared by two parts both read right', () => {
    // order: position 0 -> pattern 2, position 1 -> pattern 5
    const song: SongParts = { parts: new Map([
      // skank (instrument 3) on channel 1 in pattern 2, moved to channel 3 in pattern 5
      ['skank', part('skank', [note(0, 4, 1, 3, 4), note(1, 4, 3, 3, 4)])],
      // snare shares channel 1 with the skank in pattern 2
      ['snare', part('snare', [note(0, 8, 1, 7, 8)])],
    ]) };
    const t = partTintsByPattern(song, [2, 5]);
    const skank = dubPartIndex('skank'), snare = dubPartIndex('snare');
    expect(t[2]).toEqual([4, 1, 4, skank, 8, 1, 8, snare]);
    expect(t[5]).toEqual([4, 3, 4, skank]);
  });

  it('a pattern played twice keeps one tint per cell, and a zero-length note still covers its own row', () => {
    const song: SongParts = { parts: new Map([['bass', part('bass', [note(0, 0, 0, 1, 0), note(1, 0, 0, 1, 0)])]]) };
    expect(partTintsByPattern(song, [4, 4])[4]).toEqual([0, 0, 1, dubPartIndex('bass')]);
  });
});
