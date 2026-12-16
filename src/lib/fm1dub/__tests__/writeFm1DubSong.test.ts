import { describe, it, expect } from 'vitest';
import { fm1DubSongToTracker } from '../writeFm1DubSong';
import { FM1DUB_EV, type Fm1DubEvent, type Fm1DubWasmData } from '@/engine/fm1dub/fm1dubWasm';

// 120 BPM: one 16th-note row is 5512.5 frames, one tick (speed 6) 918.75
const ROW = 5512.5;
const data = {
  params: [], paramText: () => '', generate: async () => ({ events: [], frames: 0 }),
  pieces: [{ name: 'Test', params: [120], pool: 0 }],
  index: { tempo: 0, root: 0, mode: 0, songMode: 0, intro: 0, main: 0, outro: 0 },
} as unknown as Fm1DubWasmData;
const ev = (time: number, kind: number, note: number, vel: number, arg = 0): Fm1DubEvent => ({ time, kind, note, vel, arg });
const cell = (song: ReturnType<typeof fm1DubSongToTracker>, lane: number, row: number) =>
  song.patterns[Math.floor(row / 64)]!.channels[lane]!.rows[row % 64]!;

describe('fm1DubSongToTracker', () => {
  it('writes a sub-row offset as an EDx note delay on the row before it', () => {
    const song = fm1DubSongToTracker(data, 0, { frames: 64 * ROW, events: [ev(2.5 * ROW, FM1DUB_EV.chord, 60, 127)] }, 't');
    expect(cell(song, 0, 2)).toMatchObject({ effTyp: 0xe, eff: 0xd3, volume: 0x50 });
    expect(cell(song, 0, 3).note).toBe(0);
  });

  it('writes the song faders into the volume column', () => {
    const song = fm1DubSongToTracker(data, 0, {
      frames: 64 * ROW,
      events: [
        ev(32, FM1DUB_EV.fader, 3, 0), ev(0, FM1DUB_EV.drum, 36, 127, 0), // kick part at 0 from row 0
        ev(ROW * 8, FM1DUB_EV.fader, 3, 127), ev(ROW * 8, FM1DUB_EV.drum, 36, 127, 0), // up at row 8
        ev(ROW, FM1DUB_EV.chord, 60, 127),
        ev(ROW * 4, FM1DUB_EV.fader, 0, 64), // the chord part halves at row 4, between notes
      ],
    }, 't');
    expect(cell(song, 6, 0).volume).toBe(0x10);
    expect(cell(song, 6, 8).volume).toBe(0x50);
    expect(cell(song, 0, 1).volume).toBe(0x50);
    expect(cell(song, 0, 4)).toMatchObject({ note: 0, volume: 0x10 + 32 });
    expect(cell(song, 0, 5).volume).toBe(0);
  });

  it('grows the song to hold an event past its last frame', () => {
    const song = fm1DubSongToTracker(data, 0, { frames: 10 * ROW, events: [ev(70 * ROW, FM1DUB_EV.drum, 36, 100, 0)] }, 't');
    expect(song.patterns).toHaveLength(2);
    expect(cell(song, 6, 70).note).toBeGreaterThan(0);
  });
});
