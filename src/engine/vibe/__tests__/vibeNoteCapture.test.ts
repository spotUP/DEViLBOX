import { describe, expect, it } from 'vitest';
import { assignLanes, laneChannels, quantiseLane, rowsForBars, type VibeMidiNote } from '../vibeNoteCapture';

const note = (channel: number, midi: number, start: number, end: number): VibeMidiNote => ({ channel, midi, velocity: 1, start, end });

describe('vibeNoteCapture', () => {
  it('puts overlapping notes of one MIDI channel in separate lanes, ordered by channel', () => {
    const lanes = assignLanes([note(9, 36, 0, 0.1), note(0, 60, 0, 1), note(0, 64, 0.5, 1.5), note(0, 67, 1, 2)]);
    expect(lanes.map((l) => [l.midiChannel, l.notes.map((n) => n.midi)])).toEqual([[0, [60, 67]], [0, [64]], [9, [36]]]);
  });

  it('quantises to rows at the song tempo and drops a second note on a taken row', () => {
    // 125 BPM speed 6: a row is 0.12 s, 4 rows a beat
    const q = quantiseLane({ midiChannel: 0, notes: [note(0, 60, 0.01, 0.25), note(0, 62, 0.02, 0.1), note(0, 64, 0.47, 0.6)] }, 125, 6, 16);
    expect(q.map((n) => [n.row, n.midi, n.lengthRows])).toEqual([[0, 60, 2], [4, 64, 1]]);
    expect(rowsForBars(2, 6)).toBe(32);
  });

  it('writes one lane at the cursor channel, more lanes from channel 0 up to the song channels', () => {
    expect(laneChannels(1, 8, 5)).toEqual([5]);
    expect(laneChannels(3, 2, 5)).toEqual([0, 1]);
  });
});
