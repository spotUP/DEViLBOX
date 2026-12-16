import { describe, it, expect } from 'vitest';
import { fm1DubSongToTracker, FM1DUB_THROW_LEVEL } from '../writeFm1DubSong';
import { FM1DUB_EV, type Fm1DubEvent, type Fm1DubWasmData } from '@/engine/fm1dub/fm1dubWasm';

// 120 BPM: one 16th-note row is 5512.5 frames, one tick (speed 6) 918.75
const ROW = 5512.5;
const data = {
  params: [{ name: 'Tempo', min: 40, max: 200, def: 120 }, { name: 'Chord Cutoff', min: -50, max: 50, def: 0 },
    { name: 'Song Cutoff', min: -100, max: 100, def: 0 }, { name: 'Song Echo Send', min: 0, max: 200, def: 100 },
    { name: 'Song Noise Echo', min: 0, max: 100, def: 0 }, { name: 'Song Arc', min: -100, max: 100, def: 0 },
    { name: 'Song Arc Depth', min: -1, max: 200, def: -1 }, { name: 'Song Throw', min: 0, max: 1, def: 0 },
    { name: 'Song Throw Level', min: 0, max: 100, def: 100 }],
  paramText: () => '', generate: async () => ({ events: [], frames: 0 }),
  pieces: [0, 1].map(() => ({ name: 'Test', params: [120, 10, 0, 100, 0, 0, -1, 0, 100], pool: 0 })),
  index: { tempo: 0, root: 0, mode: 0, songMode: 0, intro: 0, main: 0, outro: 0, chordCutoff: 1, songFirst: 2 },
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

  it('writes a glide as a step lane on its knob on every channel, from the piece\'s own value', () => {
    const song = fm1DubSongToTracker(data, 0, {
      frames: 64 * ROW,
      events: [ev(32, FM1DUB_EV.param, 1, 0, -8), ev(ROW * 8, FM1DUB_EV.param, 1, 0, 15), ev(ROW, FM1DUB_EV.chord, 60, 127)],
    }, 't');
    const curves = (song.extras?.automation ?? []).filter((c) => c.parameter === 'fm1dub.1');
    expect(curves).toHaveLength(song.patterns[0]!.channels.length);
    expect(curves[0]).toMatchObject({ channelIndex: 0, parameter: 'fm1dub.1', mode: 'steps', patternId: 'fm1dub-0' });
    // -8 then 15 on the -50..+50 knob
    expect(curves[0]!.points).toEqual([{ row: 0, value: 0.42 }, { row: 8, value: 0.65 }]);
    expect(song.patterns[0]!.channels.map((c) => c.instrumentId)).toEqual([1, 2, 3, 4, 5, 6, 7, 7, 7, 7, 7, 8]);
  });

  it('writes Song Cutoff and each stab\'s throw on the chord channel, Noise Echo on the noise channel', () => {
    const song = fm1DubSongToTracker(data, 0, {
      frames: 64 * ROW,
      events: [ev(32, FM1DUB_EV.param, 2, 0, -100), ev(ROW * 4, FM1DUB_EV.param, 2, 0, 0),
        ev(ROW * 2, FM1DUB_EV.chord, 60, 127, 1), ev(ROW * 6, FM1DUB_EV.chord, 62, 127, 0),
        ev(ROW * 40, FM1DUB_EV.param, 4, 0, 50)],
    }, 't');
    const curves = song.extras?.automation ?? [];
    const of = (p: number) => curves.filter((c) => c.parameter === `fm1dub.${p}`);
    expect(of(2).map((c) => c.channelIndex)).toEqual([0]);
    expect(of(2)[0]!.points).toEqual([{ row: 0, value: 0 }, { row: 4, value: 0.5 }]);
    expect(of(7).map((c) => c.channelIndex)).toEqual([0]);
    expect(of(7)[0]!.points).toEqual([{ row: 0, value: 0 }, { row: 2, value: 1 }, { row: 6, value: 0 }]);
    expect(of(4).map((c) => c.channelIndex)).toEqual([11]);
    expect(of(4)[0]!.points).toEqual([{ row: 0, value: 0 }, { row: 40, value: 0.5 }]);
    // the tamed throw: Song Throw Level at the piece's FM1DUB_THROW_LEVEL (under the firmware's 100), chord channel only
    expect(of(8).map((c) => c.channelIndex)).toEqual([0]);
    expect(of(8)[0]!.points).toEqual([{ row: 0, value: FM1DUB_THROW_LEVEL[0]! / 100 }]);
  });

  it('writes each piece its own Song Throw Level', () => {
    expect(FM1DUB_THROW_LEVEL).toHaveLength(4);
    for (const l of FM1DUB_THROW_LEVEL) { expect(l).toBeGreaterThan(0); expect(l).toBeLessThan(100); }
    // piece 1 throws far louder per level step than the others, so it gets the lowest level
    expect(FM1DUB_THROW_LEVEL[1]).toBeLessThan(Math.min(FM1DUB_THROW_LEVEL[0]!, FM1DUB_THROW_LEVEL[2]!, FM1DUB_THROW_LEVEL[3]!));
    const song = fm1DubSongToTracker(data, 1, { frames: 64 * ROW, events: [] }, 't');
    const lane = (song.extras?.automation ?? []).filter((c) => c.parameter === 'fm1dub.8');
    expect(lane.map((c) => c.channelIndex)).toEqual([0]);
    expect(lane[0]!.points).toEqual([{ row: 0, value: FM1DUB_THROW_LEVEL[1]! / 100 }]);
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
