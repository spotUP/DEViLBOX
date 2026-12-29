/** Patterns and scenes of an EP-40 project as cells. The projects are synthetic: they prove the conversion, not the format of the box. */
import { describe, expect, it } from 'vitest';
import { midiToNoteValue } from '@/lib/tracker/noteValue';
import { TING_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { tingProjectSong } from '../tingProjectSong';
import type { TingPackPattern, TingPackProject } from '../upRoughTingPacks';
import type { UpRoughTingConfig } from '../upRoughTingParams';

const KEY = 1, LEGATO = 2, LOOP = 3, OFF = 97;
type Note = [tick: number, pad: number, length?: number, velocity?: number, key?: number];
const pattern = (group: number, number: number, bars: number, ...notes: Note[]): TingPackPattern =>
  ({ group, number, bars, notes: notes.map(([tick, pad, length = 24, velocity = 127, key = 60]) => ({ tick, pad, key, velocity, length })) });
const project = (more: Partial<TingPackProject>): TingPackProject => ({ name: 'P01', other: 0, synths: [], pads: [], ...more });
/** File pad 0 of a group is place 9 of ours, file pad 1 place 10. */
const PAD0 = midiToNoteValue(36 + 9), PAD1 = midiToNoteValue(36 + 10);
const modes = (first: number): UpRoughTingConfig => ({ pad: { 9: { playMode: first }, 10: { playMode: 0 } } });
const song = (more: Partial<TingPackProject>, config: UpRoughTingConfig = modes(0), channels = 16) => tingProjectSong(project(more), config, 5, channels);
const one = (config: UpRoughTingConfig, bars: number, ...notes: Note[]) => song({ patterns: [pattern(0, 1, bars, ...notes)], scenes: [{ number: 1, patterns: [1, 0, 0, 0] }] }, config);
const at = (s: ReturnType<typeof song>, index = 0): string[] => s.patterns[index].cells.map(({ channel, row, cell }) => `${channel}:${row}:${cell.note}`).sort();

describe('tingProjectSong', () => {
  it('keeps position, velocity and key of a note, with a note delay between two rows', () => {
    const s = one(modes(0), 1, [0, 0, 24, 64], [28, 0, 24, 127, 64], [72, 0, 24, 1, 48]);
    expect(s.patterns).toHaveLength(1);
    expect(s.patterns[0]).toMatchObject({ name: 'P01 scene 1', length: 16 });
    expect(s.patterns[0].cells).toEqual([
      { channel: 0, row: 0, cell: { note: PAD0, instrument: 5, volume: 0x10 + 32 } },
      { channel: 0, row: 1, cell: { note: PAD0, instrument: 5, volume: 0x50, effTyp: 0xe, eff: 0xd1, effTyp2: TING_FX.key, eff2: 64 } },
      { channel: 0, row: 3, cell: { note: PAD0, instrument: 5, volume: 0x11, effTyp: TING_FX.key, eff: 48 } },
    ]);
    expect(s.told.join()).not.toContain('moved');
  });

  it('counts a position between two ticks and puts it on the nearest one', () => {
    const s = one(modes(0), 1, [49, 0], [98, 0], [383, 1]);
    expect(s.patterns[0].cells.map(({ row, cell }) => [row, cell.eff])).toEqual([[2, undefined], [4, 0xd1], [15, 0xd5]]);
    expect(s.told.join()).toContain('3 notes moved to the nearest tick');
  });

  it('ends a Key note on its row, counts an end inside a row and says that a one-shot has no end', () => {
    const s = one(modes(KEY), 1, [0, 0, 48], [96, 0, 30], [0, 1, 24]);
    expect(at(s)).toEqual([`0:0:${PAD0}`, `0:2:${OFF}`, `0:4:${PAD0}`, `0:6:${OFF}`, `1:0:${PAD1}`]);
    expect(s.told).toContain('1 note end moved to a row');
    expect(s.told).toContain('length of 1 note on Oneshot pads not written');
  });

  it('gives notes that sound together their own channels, and lets Legato glide in one', () => {
    expect(at(one(modes(KEY), 1, [0, 0, 24, 100, 60], [0, 0, 24, 100, 64]))).toEqual([`0:0:${PAD0}`, `0:1:${OFF}`, `1:0:${PAD0}`, `1:1:${OFF}`]);
    expect(at(one(modes(KEY), 1, [0, 0, 96], [48, 0, 24]))).toEqual([`0:0:${PAD0}`, `0:4:${OFF}`, `1:2:${PAD0}`, `1:3:${OFF}`]);
    expect(at(one(modes(LEGATO), 1, [0, 0, 96], [48, 0, 24]))).toEqual([`0:0:${PAD0}`, `0:2:${PAD0}`, `0:3:${OFF}`]);
  });

  it('writes a pattern for each scene and plays them as the song says', () => {
    const s = song({
      patterns: [pattern(0, 1, 1, [0, 0, 384]), pattern(0, 2, 1, [96, 0]), pattern(1, 2, 2, [384, 0]), pattern(3, 9, 1, [0, 0])],
      scenes: [{ number: 1, patterns: [1, 0, 0, 0] }, { number: 2, patterns: [2, 2, 5, 0] }], scene: 1, song: [2, 1, 2, 7],
    }, modes(KEY));
    expect(s.order).toEqual([1, 0, 1]);
    expect(s.patterns.map((p) => p.length)).toEqual([16, 32]);
    expect(at(s, 0)).toEqual([`0:0:${PAD0}`]);
    expect(at(s, 1), 'the note of scene 1 ends where scene 2 starts').toEqual([`0:0:${OFF}`, `0:4:${PAD0}`, `0:5:${OFF}`, `1:16:${midiToNoteValue(36 + 12 + 9)}`]);
    for (const part of ['2 scenes as patterns with 3 notes', '1 pattern shorter than the scene', '1 pattern in no scene', '1 song position left out', 'tempo not read']) expect(s.told.join('\n')).toContain(part);
  });

  it('starts the loops of the project in the first pattern of the song', () => {
    const s = song({ patterns: [pattern(0, 1, 1, [0, 1])], scenes: [{ number: 1, patterns: [1, 0, 0, 0] }], starts: [0] }, modes(LOOP));
    expect(s.starts).toBe(1);
    expect(s.patterns[0].cells[0]).toEqual({ channel: 0, row: 0, cell: { note: PAD0, instrument: 5 } });
    expect(s.notes).toBe(1);
  });

  it('counts what has no channel, cuts a long scene in parts and says when no scene can be used', () => {
    const chord: Note[] = [60, 61, 62].map((key) => [0, 0, 24, 100, key]);
    const few = song({ patterns: [pattern(0, 1, 1, ...chord)], scenes: [{ number: 1, patterns: [1, 0, 0, 0] }] }, modes(0), 2);
    expect(few.patterns[0].cells).toHaveLength(2);
    expect(few.told).toContain('1 note left out: no free channel');
    const long = one(modes(0), 17, [16 * 384, 0]);
    expect(long.patterns.map((p) => [p.length, p.cells.map((c) => c.row)])).toEqual([[256, []], [16, [0]]]);
    expect(long.order).toEqual([0, 1]);
    expect(song({ patterns: [pattern(0, 1, 1, [0, 0])] })).toMatchObject({ patterns: [], told: [expect.stringContaining('No scene')] });
  });
});
