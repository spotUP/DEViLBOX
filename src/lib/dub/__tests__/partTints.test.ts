import { describe, it, expect } from 'vitest';
import type { PartKind, PartNote, SongPart, SongParts } from '@/bridge/analysis/songParts';
import { partColorAt, partTintsByPattern } from '../partTints';
import { DUB_PART_COLORS, DUB_PART_PALETTE, dubEchoIndex, dubPartIndex } from '@/constants/dubPartColors';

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

  it('an echo lane takes a lighter shade of the colour of the lane it echoes', () => {
    // lead on channel 3; channel 4 repeats it two rows later (echoOf 3)
    const song: SongParts = { parts: new Map([['lead', part('lead', [
      note(0, 0, 3, 5, 4),
      { ...note(0, 2, 4, 6, 4), echoOf: 3 },
    ])]]) };
    const lead = dubPartIndex('lead');
    const t = partTintsByPattern(song, [0])[0];
    expect(t).toEqual([0, 3, 4, lead, 2, 4, 4, dubEchoIndex(lead)]);
    const source = DUB_PART_PALETTE[lead], echo = DUB_PART_PALETTE[dubEchoIndex(lead)];
    expect(source).toBe(DUB_PART_COLORS[lead].color);
    // every channel of the echo shade is at or above the source's: lighter, same hue family
    for (const shift of [16, 8, 0]) {
      const ch = (hex: string) => (parseInt(hex.slice(1), 16) >> shift) & 255;
      expect(ch(echo)).toBeGreaterThanOrEqual(ch(source));
    }
    expect(echo).not.toBe(source);
  });
});

describe('partColorAt', () => {
  const kick = dubPartIndex('kick'), bass = dubPartIndex('bass');
  // channel 0: kick rows 0..3, bass rows 8..11; channel 1: nothing
  const tints = [0, 0, 4, kick, 8, 0, 4, bass];
  it('reads the part holding the lane at the row, else the lane\'s first part, else nothing', () => {
    expect(partColorAt(tints, 0, 2)).toBe(DUB_PART_PALETTE[kick]);
    expect(partColorAt(tints, 0, 9.5)).toBe(DUB_PART_PALETTE[bass]);
    expect(partColorAt(tints, 0, 6)).toBe(DUB_PART_PALETTE[kick]);
    expect(partColorAt(tints, 1, 0)).toBeUndefined();
    expect(partColorAt(undefined, 0, 0)).toBeUndefined();
  });
});
