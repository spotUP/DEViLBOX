import { describe, it, expect } from 'vitest';
import { fm1DubSongToTracker } from '../writeFm1DubSong';
import { FM1DUB_EV, type Fm1DubEvent, type Fm1DubWasmData } from '@/engine/fm1dub/fm1dubWasm';

// 120 BPM: one 16th-note row is 5512.5 frames, one tick (speed 6) 918.75
const ROW = 5512.5;
const data = {
  params: [{ name: 'Tempo', min: 40, max: 200, def: 120 }, { name: 'Chord Cutoff', min: -50, max: 50, def: 0 }],
  paramText: () => '', generate: async () => ({ events: [], frames: 0 }),
  pieces: [{ name: 'Test', params: [120, 10], pool: 0 }],
  index: { tempo: 0, root: 0, mode: 0, songMode: 0, intro: 0, main: 0, outro: 0, chordCutoff: 1 },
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
    // the row-0 kick is silent its whole life (fader 0 until the next kick): not written
    expect(cell(song, 6, 0).note).toBe(0);
    expect(cell(song, 6, 8).volume).toBe(0x50);
    expect(cell(song, 0, 1).volume).toBe(0x50);
    expect(cell(song, 0, 4)).toMatchObject({ note: 0, volume: 0x10 + 32 });
    expect(cell(song, 0, 5).volume).toBe(0);
  });

  it('holds the noise from row 0 on its own lane and writes the noise fader into its volume column', () => {
    const song = fm1DubSongToTracker(data, 0, {
      frames: 64 * ROW,
      events: [ev(32, FM1DUB_EV.fader, 5, 0), ev(ROW * 8, FM1DUB_EV.fader, 5, 127), ev(ROW * 16, FM1DUB_EV.fader, 5, 64)],
    }, 't');
    const noise = song.patterns[0]!.channels.findIndex((c) => c.name === 'Noise');
    expect(noise).toBe(11);
    expect(song.instruments.find((i) => i.id === cell(song, noise, 0).instrument)?.fm1dub?.voice).toBe(12);
    // struck at fader 0 and raised later: volume 01, so the later cells can raise it (gain = cell / note volume)
    expect(cell(song, noise, 0)).toMatchObject({ volume: 0x11 });
    expect(cell(song, noise, 0).note).toBeGreaterThan(0);
    expect(cell(song, noise, 8)).toMatchObject({ note: 0, volume: 0x50 });
    expect(cell(song, noise, 16)).toMatchObject({ note: 0, volume: 0x10 + 32 });
  });

  it('grows the song to hold an event past its last frame', () => {
    const song = fm1DubSongToTracker(data, 0, { frames: 10 * ROW, events: [ev(70 * ROW, FM1DUB_EV.drum, 36, 100, 0)] }, 't');
    expect(song.patterns).toHaveLength(2);
    expect(cell(song, 6, 70).note).toBeGreaterThan(0);
  });

  it('puts a second note of one lane in one row on an extra channel of that lane', () => {
    const song = fm1DubSongToTracker(data, 0, {
      frames: 64 * ROW,
      events: [ev(ROW, FM1DUB_EV.chord, 60, 127), ev(ROW * 1.5, FM1DUB_EV.chord, 63, 127), ev(ROW * 4, FM1DUB_EV.chordOff, 0, 0)],
    }, 't');
    const extra = song.patterns[0]!.channels.findIndex((c) => c.name === 'Chord 2');
    expect(extra).toBe(12);
    expect(cell(song, 0, 1).note).toBeGreaterThan(0);
    expect(cell(song, extra, 1)).toMatchObject({ effTyp: 0xe, eff: 0xd3 });
    expect(cell(song, extra, 1).note).toBe(cell(song, 0, 1).note + 3);
    // the generator's chord OFF is not written: the stabs ring out as on the device
    expect(cell(song, 0, 4).note).toBe(0);
    expect(cell(song, extra, 4).note).toBe(0);
  });

  it('writes the Song-mode filter sweep as a Chord Cutoff lane on the chord channels', () => {
    const song = fm1DubSongToTracker(data, 0, {
      frames: 64 * ROW,
      events: [ev(32, FM1DUB_EV.filter, 0, 64 - 18), ev(ROW * 8, FM1DUB_EV.filter, 0, 64 + 5), ev(ROW, FM1DUB_EV.chord, 60, 127)],
    }, 't');
    const curves = song.extras?.automation ?? [];
    expect(curves).toHaveLength(1);
    expect(curves[0]).toMatchObject({ channelIndex: 0, parameter: 'fm1dub.1', mode: 'steps', patternId: 'fm1dub-0' });
    // the piece's own +10, -18 then +5 steps, on the -50..+50 knob
    expect(curves[0]!.points).toEqual([{ row: 0, value: 0.42 }, { row: 8, value: 0.65 }]);
    expect(song.patterns[0]!.channels[0]!.instrumentId).toBe(1);
  });

  it('writes a fader move during a held note as a volume cell, and none past the note\'s OFF', () => {
    const song = fm1DubSongToTracker(data, 0, {
      frames: 64 * ROW,
      events: [
        ev(ROW, FM1DUB_EV.bassOn, 36, 127), ev(ROW * 4, FM1DUB_EV.fader, 2, 64), ev(ROW * 6, FM1DUB_EV.bassOff, 36, 0),
        ev(ROW * 8, FM1DUB_EV.fader, 2, 127),
      ],
    }, 't');
    expect(cell(song, 5, 1).volume).toBe(0x50);
    expect(cell(song, 5, 4)).toMatchObject({ note: 0, volume: 0x10 + 32 });
    expect(cell(song, 5, 6).note).toBe(97);
    expect(cell(song, 5, 8).volume).toBe(0);
  });

  it('writes no note cell at volume 00 and parts audible from row 0 with no intro', () => {
    const song = fm1DubSongToTracker(data, 0, {
      frames: 64 * ROW,
      events: [ev(0, FM1DUB_EV.chord, 60, 127), ev(0, FM1DUB_EV.drum, 36, 127, 0), ev(ROW * 2, FM1DUB_EV.fader, 3, 0),
        ev(ROW * 4, FM1DUB_EV.drum, 36, 127, 0), ev(ROW * 4, FM1DUB_EV.chordOff, 0, 0)],
    }, 't');
    expect(cell(song, 0, 0).volume).toBe(0x50);
    expect(cell(song, 6, 0).volume).toBe(0x50);
    expect(cell(song, 11, 0).volume).toBe(0x50);
    expect(cell(song, 6, 4).note).toBe(0); // the kick at fader 0 for its whole life
    for (const pat of song.patterns) for (const ch of pat.channels) for (const c of ch.rows) {
      if (c.note > 0 && c.note < 97) expect(c.volume).toBeGreaterThan(0x10);
      expect(c.note).not.toBe(97);
    }
  });
});
