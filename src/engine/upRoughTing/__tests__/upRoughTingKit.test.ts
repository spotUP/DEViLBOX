/** What the front and the MIDI knobs store: values stay in range, and a pack never writes over a pad in use. */
import { describe, expect, it } from 'vitest';
import {
  listTingSounds, loadTingPack, numberTingPack, stepTingSound, tingPosition, tingRange, tingSoundOf, tingValue, withTingPosition, withTingProject, withTingSound, withTingValue,
} from '../upRoughTingKit';
import type { TingPack, TingPackSound } from '../upRoughTingPacks';
import type { UpRoughTingConfig } from '../upRoughTingParams';

const FRAMES = 100;
const pack = (sounds: Partial<TingPackSound>[]): TingPack => ({
  name: 'ours', pak: false, presets: [], projects: [], notices: [], close: () => {},
  sounds: sounds.map((s, i) => ({ name: `s${i}`, rate: 22050, channels: 1, bits: 16, frames: FRAMES, ...s })),
  read: (i) => new Int16Array(FRAMES).fill(i + 1),
});

describe('Up Rough Ting kit', () => {
  it('keeps a value whole and in range, and refuses what is not a control', () => {
    expect(tingValue(withTingValue({}, 'pad', 3, 'pan', 99.6), 'pad', 3, 'pan')).toBe(16);
    const config: UpRoughTingConfig = {};
    for (const next of [withTingValue(config, 'pad', 48, 'pan', 1), withTingValue(config, 'pad', 0, 'nothing', 1), withTingValue(config, 'pad', 0, 'pan', NaN)]) expect(next).toBe(config);
    expect(tingPosition(withTingPosition({}, 'group', 1, 'level', 0.4), 'group', 1, 'level')).toBeCloseTo(0.4, 2);
  });

  it('puts a pack on the empty pads of the chosen group only', () => {
    const before = withTingValue({}, 'pad', 13, 'sound', 500);
    const { config, pad, notices } = loadTingPack(before, 14, numberTingPack(before, pack([{}, {}, {}])));
    expect([pad, notices]).toEqual([14, []]);
    expect([12, 13, 14, 15, 16].map((p) => tingValue(config, 'pad', p, 'sound'))).toEqual([1, 500, 2, 3, 0]);
    expect(tingValue(config, 'pad', 0, 'sound')).toBe(0);
    expect(tingSoundOf(config, 14)?.name).toBe('s1');
    expect(tingRange(config, 'pad', 14, 'trimStart')).toEqual([0, FRAMES]);
  });

  /** Pads `from`..`to` hold sound 500, which the instrument stores. */
  const full = (from: number, to: number, config: UpRoughTingConfig = { sounds: [{ number: 500, name: 'mine', rate: 8000, channels: 1, pcm: '' }] }): UpRoughTingConfig =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i).reduce((c, p) => withTingValue(c, 'pad', p, 'sound', 500), config);
  const soundsOf = (config: UpRoughTingConfig, from: number, count: number): number[] => Array.from({ length: count }, (_, i) => tingValue(config, 'pad', from + i, 'sound'));

  it('puts a pack on the next all empty group when the chosen group is full, and says so', () => {
    // group B full, group C holds one sound, group D and A empty: D is the first all empty one after B
    const before = full(24, 24, full(12, 23));
    const { config, pad, notices } = loadTingPack(before, 14, numberTingPack(before, pack([{}, {}, {}])));
    expect(soundsOf(config, 36, 4)).toEqual([1, 2, 3, 0]);
    expect(soundsOf(config, 12, 12)).toEqual(soundsOf(before, 12, 12));
    expect(pad).toBe(38);
    expect(notices).toEqual(['Group B Bass is full: the pack is on group D Shots.']);
  });

  it('takes the next group with an empty pad when no group is all empty, wrapping round', () => {
    const before = full(1, 11, full(12, 47));
    const { config, pad, notices } = loadTingPack(before, 40, numberTingPack(before, pack([{}, {}])));
    expect(soundsOf(config, 0, 2)).toEqual([1, 500]);
    expect(pad).toBe(4);
    expect(notices).toEqual([
      'Group D Shots is full: the pack is on group A Drums.',
      '1 sound of the pack found no empty pad in group A Drums: s1. Press Sound twice for the list of sounds, or Minus and Plus, to put a sound of the pack on a pad.',
    ]);
  });

  it('writes over nothing when all 48 pads hold a sound, and says how to go on', () => {
    const before = full(0, 47);
    const { config, pad, notices } = loadTingPack(before, 14, numberTingPack(before, pack([{}, {}])));
    expect(config).toBe(before);
    expect(pad).toBe(14);
    expect(notices).toEqual(['All 48 pads hold a sound, so no sound of the pack is on a pad. Press Sound twice for the list of sounds, or Minus and Plus, to put a sound of the pack on a pad.']);
  });

  it('counts the sounds of a pack that found no pad', () => {
    const open = numberTingPack({}, pack(Array.from({ length: 13 }, () => ({}))));
    const thirteen = loadTingPack({}, 0, open);
    expect(soundsOf(thirteen.config, 0, 12)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(thirteen.notices).toEqual(['1 sound of the pack found no empty pad in group A Drums: s12. Press Sound twice for the list of sounds, or Minus and Plus, to put a sound of the pack on a pad.']);
    expect(listTingSounds(thirteen.config, open).map((s) => s.number)).toContain(13);
    const before = full(0, 7);
    expect(loadTingPack(before, 0, numberTingPack(before, pack(Array.from({ length: 13 }, () => ({}))))).notices)
      .toEqual(['9 sounds of the pack found no empty pad in group A Drums. Press Sound twice for the list of sounds, or Minus and Plus, to put a sound of the pack on a pad.']);
  });

  it('does not store the audio of a pack twice when it is opened again', () => {
    const first = loadTingPack({}, 0, numberTingPack({}, pack([{}, {}]))).config;
    const again = loadTingPack(first, 0, numberTingPack(first, pack([{}, {}]))).config;
    expect(soundsOf(again, 0, 5)).toEqual([1, 2, 1, 2, 0]);
    expect(again.sounds?.map((s) => s.number)).toEqual([1, 2]);
  });

  it('gives a sound the number of its file, or a free one when that is taken', () => {
    const config: UpRoughTingConfig = { sounds: [{ number: 7, name: 'mine', rate: 8000, channels: 1, pcm: '' }] };
    expect(numberTingPack(config, pack([{ number: 7 }, { number: 9 }])).numbers).toEqual([1, 9]);
  });

  it('takes the settings of the file, and gives them back with the sound; what the user turned stays', () => {
    const open = numberTingPack({}, pack([{ mode: 'loop', root: 50, tempo: 90, pan: 400 }, {}]));
    let config = withTingSound({}, 0, 1, open);
    expect(config.pad?.[0]).toEqual({ sound: 1, playMode: 3, rootNote: 50, sampleTempo: 9000 });
    config = withTingValue(config, 'pad', 0, 'attack', 20);
    config = stepTingSound(config, 0, 1, open);
    expect(config.pad?.[0]).toEqual({ sound: 2, attack: 20 });
    // The pack can give sound 1 again, so the instrument does not keep it
    expect(config.sounds?.map((s) => s.number)).toEqual([2]);
  });

  it('opens a project: each pad gets the sound the project names with its own settings, the other pads become empty', () => {
    const before = withTingValue(withTingValue({}, 'pad', 5, 'sound', 500), 'pad', 5, 'pan', 3);
    const open = numberTingPack(before, pack([{ number: 824, mode: 'loop', tempo: 85 }, { number: 48 }, { number: 9 }]));
    const config = withTingProject(before, open, { name: 'P01', other: 1, pads: [{ pad: 0, sound: 824 }, { pad: 21, sound: 48 }] });
    // a p01 is key 7, nine above the lowest pad; b p10 is the lowest pad of its group
    expect([0, 5, 9, 12, 21].map((p) => tingValue(config, 'pad', p, 'sound'))).toEqual([0, 0, 824, 48, 0]);
    expect(tingValue(config, 'pad', 9, 'playMode')).toBe(3);
    expect(tingValue(config, 'pad', 9, 'sampleTempo')).toBe(8500);
    expect(tingValue(config, 'pad', 5, 'pan')).toBe(3); // what the user turned stays
    expect(config.sounds?.map((s) => s.number)).toEqual([824, 48]);
  });

  it('lists the sounds of the instrument and of the open pack by number, with what the file says of them', () => {
    const before = withTingSound({}, 0, 1, numberTingPack({}, pack([{}])));
    const open = numberTingPack(before, pack([{ number: 7, name: 'drums', mode: 'loop', tempo: 85, frames: 44100, rate: 22050 }, { number: 3, name: 'kick', mode: 'oneshot' }]));
    expect(listTingSounds(before, open)).toEqual([
      { number: 1, name: 's0', seconds: FRAMES / 22050 },
      { number: 3, name: 'kick', seconds: FRAMES / 22050, loop: false, tempo: undefined },
      { number: 7, name: 'drums', seconds: 2, loop: true, tempo: 85 },
    ]);
  });

  it('keeps a sound no pad plays when no open pack can give it again', () => {
    const config = withTingSound(withTingSound({}, 0, 1, numberTingPack({}, pack([{}]))), 0, 0);
    expect(config.sounds).toHaveLength(1);
  });
});
