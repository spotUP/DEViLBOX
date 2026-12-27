/** What the front and the MIDI knobs store: values stay in range, and a pack replaces the whole kit. */
import { describe, expect, it } from 'vitest';
import {
  listTingSounds, loadTingPack, numberTingPack, stepTingSound, tingKeys, tingPosition, tingRange, tingValue, withTingPosition, withTingProject, withTingSound, withTingValue,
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

  const soundsOf = (config: UpRoughTingConfig, from: number, count: number): number[] => Array.from({ length: count }, (_, i) => tingValue(config, 'pad', from + i, 'sound'));
  const many = (count: number): TingPack => pack(Array.from({ length: count }, () => ({})));
  const upTo = (count: number): number[] => Array.from({ length: count }, (_, i) => i + 1);
  /** All 48 pads play sound 7 of the user, panned; group, master, Keys and voice settings are turned. */
  const full = (): UpRoughTingConfig => ({
    pad: Object.fromEntries(Array.from({ length: 48 }, (_, i) => [i, { sound: 7, pan: 5 }])),
    group: { 1: { level: 40 } }, master: { 0: { volume: 60 } }, keys: { on: 1, pad: 3, scale: 2 },
    voice: { values: { sound2: 7, duck2: 300, level: 90 } },
    sounds: [{ number: 7, name: 'mine', rate: 8000, channels: 1, pcm: '' }],
  } as UpRoughTingConfig);

  it('replaces the whole kit with a pack: old sounds and pad settings go, the numbers of the pack stay', () => {
    const { config, open, pad, notices } = loadTingPack(full(), 14, pack([{ number: 7 }, { number: 9 }, { number: 824 }]));
    expect([pad, notices]).toEqual([0, []]);
    expect(open.numbers).toEqual([7, 9, 824]);
    expect(config.pad).toEqual({ 0: { sound: 7 }, 1: { sound: 9 }, 2: { sound: 824 } });
    expect(config.sounds?.map((s) => [s.number, s.name])).toEqual([[7, 's0'], [9, 's1'], [824, 's2']]);
    expect(tingRange(config, 'pad', 1, 'trimStart')).toEqual([0, FRAMES]);
  });

  it('keeps the group, master and voice settings with a pack and turns Keys off, so each pad plays its own sound; a voice slot loses its sound, which is gone', () => {
    const before = full(), { config } = loadTingPack(before, 14, many(2));
    expect([config.group, config.master, tingKeys(config)]).toEqual([before.group, before.master, { ...tingKeys(before), on: false }]);
    expect(config.voice?.values).toEqual({ sound2: 0, duck2: 300, level: 90 });
  });

  it('puts a file with one sound on the chosen pad and touches nothing else', () => {
    const before = full(), { config, pad, notices } = loadTingPack(before, 14, pack([{ number: 7 }]));
    expect([pad, notices]).toEqual([14, []]);
    expect(config).toEqual({ ...before, pad: { ...before.pad, 14: { sound: 1, pan: 5 } }, sounds: [...before.sounds!, expect.objectContaining({ number: 1, name: 's0' })] });
  });

  it('runs over into the next group after twelve sounds', () => {
    const { config, notices } = loadTingPack({}, 30, many(13));
    expect(soundsOf(config, 0, 14)).toEqual([...upTo(13), 0]);
    expect(notices).toEqual([]);
  });

  it('leaves the sounds after the 48th in the list and says so', () => {
    const { config, open, notices } = loadTingPack(full(), 0, many(49));
    expect(soundsOf(config, 0, 48)).toEqual(upTo(48));
    expect(notices).toEqual(['1 sound of the pack found no pad, all 48 are in use: s48. Press Sound twice for the list of sounds, or Minus and Plus, to put a sound of the pack on a pad.']);
    expect(listTingSounds(config, open).map((s) => s.number)).toEqual(upTo(49));
    expect(loadTingPack({}, 0, many(52)).notices[0]).toMatch(/^4 sounds of the pack found no pad, all 48 are in use\. Press/);
  });

  const named = (...names: string[]): TingPack => pack(names.map((name) => ({ name })));

  it('puts each sound in the group its name says: drums and fills, bass, melody, voices', () => {
    const four = named('81 drskl drms a 81', '82 drskl drms b 81', '83 drskl fill a 81', '84 drskl bass a 81', '85 drskl bass b 81', '86 drskl mel a 81', 'mpc melo a 90', 'vox hey');
    const { config, pad, notices } = loadTingPack({}, 30, four);
    expect([0, 1, 2, 12, 13, 24, 25, 36].map((p) => tingValue(config, 'pad', p, 'sound'))).toEqual(upTo(8));
    expect(Object.keys(config.pad ?? {}).length).toBe(8);
    expect([pad, notices]).toEqual([0, []]);
    // no drums: the chosen pad is the first that has a sound
    expect(loadTingPack({}, 0, named('mel a', 'bass a')).pad).toBe(12);
  });

  it('the first word that fits counts, as a whole word', () => {
    const { config } = loadTingPack({}, 0, named('bass drum', 'owlbass', 'custom hatch', 'snare_02'));
    // 'custom hatch' says nothing and takes the free pad after the drums
    expect([0, 1, 2, 12].map((p) => tingValue(config, 'pad', p, 'sound'))).toEqual([1, 4, 3, 2]);
  });

  it('loses no sound of a full group: the rest and the names that say nothing take the free pads from group A on', () => {
    const names = [...Array.from({ length: 14 }, (_, i) => `mel ${i}`), 'strange', 'kick'];
    const { config, notices } = loadTingPack({}, 0, named(...names));
    expect(soundsOf(config, 24, 12)).toEqual(upTo(12));
    expect(soundsOf(config, 0, 5)).toEqual([16, 13, 14, 15, 0]);
    expect(notices).toEqual([]);
  });

  it('names the sounds that are really left when the pack has more than 48', () => {
    const { notices } = loadTingPack({}, 0, named(...Array.from({ length: 48 }, (_, i) => `s${i}`), 'kick'));
    expect(notices[0]).toMatch(/^1 sound of the pack found no pad, all 48 are in use: s47\./);
  });

  it('a pack with projects fills the pads in order, whatever the names say', () => {
    const { config } = loadTingPack({}, 0, { ...named('mel a', 'bass a'), projects: [{ name: 'P1', pads: [], other: 0 }] });
    expect(soundsOf(config, 0, 3)).toEqual([1, 2, 0]);
  });

  it('gives the same kit when the same pack is opened twice', () => {
    const first = loadTingPack({}, 0, many(13));
    expect(loadTingPack(first.config, 5, many(13)).config).toEqual(first.config);
  });

  it('changes nothing when a sound of the pack cannot be read', () => {
    const before = full(), broken = { ...many(3), read: (i: number) => { if (i === 2) throw new Error('damaged'); return new Int16Array(FRAMES); } };
    expect(() => loadTingPack(before, 0, broken)).toThrow('damaged');
    expect(before).toEqual(full());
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
