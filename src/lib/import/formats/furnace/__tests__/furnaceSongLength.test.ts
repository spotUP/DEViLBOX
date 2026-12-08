import { describe, expect, it } from 'vitest';
import type { FurnaceModule } from '../../FurnaceSongParser';
import { furnaceSongEndSeconds } from '../furnaceSongLength';

type Fx = Array<{ type: number; value: number }>;

/** One channel, `orders` orders of 48 rows, speed 5 at 60 Hz; `fx[ord][row]` puts effects on a row. */
function song(orders: number, fx: Record<number, Record<number, Fx>> = {}): FurnaceModule {
  const patterns = new Map();
  for (let o = 0; o < orders; o++) {
    patterns.set(`0_0_${o}`, { subsong: 0, channel: 0, index: o, name: '',
      rows: Array.from({ length: 48 }, (_, r) => ({ note: -1, octave: 0, instrument: -1, volume: -1, effects: fx[o]?.[r] ?? [] })) });
  }
  return {
    grooves: [], patterns,
    subsongs: [{ speed1: 5, speed2: 5, hz: 60, patLen: 48, ordersLen: orders, virtualTempo: 150, virtualTempoD: 150,
      orders: [Array.from({ length: orders }, (_, o) => o)] }],
  } as unknown as FurnaceModule;
}

describe('furnaceSongEndSeconds', () => {
  it('measures a one-shot song: 48 rows at speed 5, 60 Hz = 4.0 s', () => {
    expect(furnaceSongEndSeconds(song(1))?.end).toBeCloseTo(4.0, 9);
  });
  it('follows 0D breaks and 0F speed changes', () => {
    // order 0 breaks after row 11 (12 rows) into order 1 row 24 (24 rows left); 0F with two speeds sets speed 2 (Furnace playback.cpp), so those rows alternate 5/10
    const m = song(2, { 0: { 11: [{ type: 0x0d, value: 24 }] }, 1: { 24: [{ type: 0x0f, value: 10 }] } });
    expect(furnaceSongEndSeconds(m)?.end).toBeCloseTo((12 * 5 + 12 * 5 + 12 * 10) / 60, 9);
  });
  it('reports the start of the row with the first note', () => {
    const m = song(1);
    m.patterns.get('0_0_0')!.rows[6].note = 60;
    expect(furnaceSongEndSeconds(m)?.firstNote).toBeCloseTo(0.5, 9);
  });
  it('returns undefined for a song that loops with 0B', () => {
    expect(furnaceSongEndSeconds(song(1, { 0: { 47: [{ type: 0x0b, value: 0 }] } }))).toBeUndefined();
  });
});
