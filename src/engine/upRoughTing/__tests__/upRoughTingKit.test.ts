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
    const config = loadTingPack(before, 14, numberTingPack(before, pack([{}, {}, {}])));
    expect([12, 13, 14, 15, 16].map((p) => tingValue(config, 'pad', p, 'sound'))).toEqual([1, 500, 2, 3, 0]);
    expect(tingValue(config, 'pad', 0, 'sound')).toBe(0);
    expect(tingSoundOf(config, 14)?.name).toBe('s1');
    expect(tingRange(config, 'pad', 14, 'trimStart')).toEqual([0, FRAMES]);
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
