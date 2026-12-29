/** What the front and the MIDI knobs store: values stay in range, and a pack replaces the whole kit. */
import { describe, expect, it } from 'vitest';
import {
  listTingSounds, loadTingPack, numberTingPack, tingNoRoom, TING_KEY_PLACES, TING_ROOM, stepTingSound, tingKeys, tingPosition, tingRange, tingValue, withTingPosition, withTingProject, withTingSound, withTingSynth, withTingValue, tingSynthOf,
} from '../upRoughTingKit';
import type { TingPack, TingPackSound } from '../upRoughTingPacks';
import { UP_ROUGH_TING_PARAMS, type UpRoughTingConfig } from '../upRoughTingParams';
import { withTingChop } from '../upRoughTingKit';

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

  it('a pack made here with one sound replaces the kit and goes on the pad its name says, not on the chosen one', () => {
    const { config, pad, whole } = loadTingPack(full(), 14, { ...pack([{ name: 'A01 one take.wav' }]), name: 'My Pack 125 BPM.zip' });
    expect(pad).toBe(TING_KEY_PLACES[0]);
    expect(config.pad).toEqual({ [TING_KEY_PLACES[0]]: { sound: 1 } });
    expect(config.sounds).toHaveLength(1);
    expect(whole).toBe(true);
    // a pack of one sound that names no pad is a single sound, as before
    expect(loadTingPack(full(), 14, pack([{ name: 'kick.wav' }]))).toMatchObject({ pad: 14, whole: false });
  });

  it('names the sounds that the memory has no room for, with the length that fits', () => {
    const rate = 48000, half = Math.ceil(TING_ROOM / 2);
    expect(tingNoRoom([{ name: 'a', rate, frames: TING_ROOM - 1 }])).toBe('');
    expect(tingNoRoom([{ name: 'a', rate, frames: TING_ROOM }])).toMatch(/^No memory for a\. It does not play\. .* 2796 seconds at 48000 Hz/);
    // the second has no room, the short third still has
    expect(tingNoRoom([{ name: 'a', rate, frames: half }, { name: 'b', rate, frames: half }, { name: 'c', rate, frames: 100 }])).toMatch(/^No memory for b\. It does not play\. .* 1398 seconds are left for it/);
    expect(tingNoRoom([{ name: 'a', rate, frames: half }, { name: 'b', rate, frames: half }, { name: 'c', rate, frames: half }])).toMatch(/^No memory for b, c\. They do not play\./);
    // the core keeps every second frame of a sound above 65535 Hz
    expect(tingNoRoom([{ name: 'a', rate: 96000, frames: TING_ROOM + 1000 }])).toBe('');
  });

  it('runs over into the next group after twelve sounds', () => {
    const { config, notices } = loadTingPack({}, 30, many(13));
    expect(soundsOf(config, 0, 14)).toEqual([...upTo(13), 0]);
    expect(notices).toEqual([]);
  });

  it('leaves the sounds after the 48th in the list and says so', () => {
    const { config, open, notices } = loadTingPack(full(), 0, many(49));
    expect(soundsOf(config, 0, 48)).toEqual(upTo(48));
    expect(notices).toEqual(['1 sound of the pack found no pad, all 48 are in use: s48. Press Sound twice for the list of sounds, or Minus and Plus, to put a sound of the pack on a pad. The song keeps only the sounds that are on a pad: after a reload, load the pack again for the others.']);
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

  it('a loop of a pack plays as the pack says, also on a pad that was made a Loop pad by hand', () => {
    const open = numberTingPack({}, pack([{ mode: 'loop', tempo: 90, followsTempo: true }, { mode: 'loop' }]));
    const byHand = withTingValue({}, 'pad', 0, 'playMode', 3);
    for (const start of [{}, byHand]) expect(withTingSound(start, 0, 1, open).pad?.[0]).toEqual({ sound: 1, playMode: 3, sampleTempo: 9000, timeMode: 1 });
    expect(withTingSound(withTingValue(byHand, 'pad', 0, 'slices', 16), 0, 1, open).pad?.[0].slices).toBe(16); // what the user turned stays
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

  it('opens a project with what it sets on a pad over the settings of the sound, and nothing of the project before it', () => {
    const open = numberTingPack({}, pack([{ number: 824, amplitude: 100, release: 15 }]));
    const first = withTingProject({}, open, { name: 'P01', other: 0, pads: [{ pad: 0, sound: 824, amplitude: 64, release: 0, trimStart: 1, trimLength: 2 }], synths: [{ pad: 1, synth: 5, amplitude: 112 }] });
    expect(first.pad?.[9]).toEqual({ sound: 824, amplitude: 64, release: 0, trimStart: 1, trimLength: 2 });
    expect(tingValue(first, 'pad', 10, 'amplitude')).toBe(112);
    expect(withTingProject(first, open, { name: 'P02', other: 0, pads: [{ pad: 0, sound: 824, amplitude: 90, release: 255 }] }).pad?.[9]).toEqual({ sound: 824, amplitude: 90, release: 255 });
    // pitch, pan, attack and choke, on a sample pad and on a synth pad; the next project that does not say them leaves none behind
    const settings = { pitch: -300, pan: 7, attack: 40, muteGroup: 1 };
    const set = withTingProject({}, open, { name: 'P03', other: 0, pads: [{ pad: 0, sound: 824, ...settings }], synths: [{ pad: 1, synth: 5, pan: -4, attack: 9, muteGroup: 1 }] });
    expect(set.pad?.[9]).toEqual({ sound: 824, amplitude: 100, release: 15, ...settings });
    expect(['pan', 'attack', 'muteGroup'].map((key) => tingValue(set, 'pad', 10, key))).toEqual([-4, 9, 1]);
    const next = withTingProject(set, open, { name: 'P04', other: 0, pads: [{ pad: 0, sound: 824 }], synths: [{ pad: 1, synth: 5 }] });
    for (const pad of [9, 10]) expect(['pitch', 'pan', 'attack', 'muteGroup'].map((key) => tingValue(next, 'pad', pad, key))).toEqual([0, 0, 0, 0]);
  });

  it('opens a project over synth pads: the project replaces them, also where its pad is empty', () => {
    const before = withTingSynth(withTingSynth({}, 9, 3), 5, 4);
    const open = numberTingPack(before, pack([{ number: 824 }]));
    const config = withTingProject(before, open, { name: 'P01', other: 0, pads: [{ pad: 0, sound: 824 }] });
    expect(tingSynthOf(withTingProject(before, open, { name: 'P02', other: 0, pads: [], synths: [{ pad: 0, synth: 6 }] }), 9)).toBe(6);
    expect([5, 9].map((p) => [tingSynthOf(config, p), tingValue(config, 'pad', p, 'sound')])).toEqual([[0, 0], [0, 824]]);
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

describe('Up Rough Ting: Chop to Pads', () => {
  /** 1000 frames, mono */
  const sound = { number: 7, name: 'break', rate: 22050, channels: 1 as const, pcm: btoa('\0'.repeat(2000)) };
  const kit = (pad: Record<number, Record<string, number>>): UpRoughTingConfig => ({ sounds: [sound], pad });

  it('cuts the region of the pad in equal parts onto the pads after it, and the pad keeps the whole sample', () => {
    const config = kit({ 3: { sound: 7, pan: 5, playMode: 3, timeMode: 1, bars: 2, trimStart: 100, trimLength: 800 }, 5: { sound: 9, pan: 2, attack: 9 } });
    const { config: made, pads, problem } = withTingChop(config, 3, 8);
    expect(problem).toBeUndefined();
    expect(pads).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
    // what was turned on the pad goes along; a part is no loop and is not stretched
    pads.forEach((p, i) => expect(made.pad![p]).toEqual({ sound: 7, pan: 5, trimStart: 100 + i * 100, trimLength: 100 }));
    expect(made.pad![3]).toBe(config.pad![3]);
    expect(made.pad![12]).toBeUndefined();
    expect(made.sounds).toBe(config.sounds);
  });

  it('runs on into the next group, and the last part takes the frames the division left over', () => {
    const { config: made, pads } = withTingChop(kit({ 6: { sound: 7, trimStart: 194 } }), 6, 12);
    expect(pads).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(made.pad![7]).toEqual({ sound: 7, trimStart: 194, trimLength: 67 });
    expect(made.pad![18]).toEqual({ sound: 7, trimStart: 194 + 11 * 67, trimLength: 806 - 11 * 67 });
    expect(withTingChop(kit({ 35: { sound: 7 } }), 35, 12).pads).toHaveLength(12);
  });

  it('changes nothing and says why: an empty pad, a synth pad, too few pads after it, a region shorter than the parts', () => {
    const cases: [UpRoughTingConfig, number, number, RegExp][] = [
      [kit({}), 0, 4, /No sample/], [kit({ 0: { sound: 7, source: 1, synthPreset: 2 } }), 0, 4, /synth pad/],
      [kit({ 40: { sound: 7 } }), 40, 8, /Needs 8 pads/], [kit({ 36: { sound: 7 } }), 36, 12, /Needs 12 pads/],
      [kit({ 0: { sound: 7, trimStart: 997 } }), 0, 4, /shorter/],
    ];
    for (const [config, pad, parts, why] of cases) {
      const made = withTingChop(config, pad, parts);
      expect(made.config).toBe(config);
      expect(made.pads).toEqual([]);
      expect(made.problem).toMatch(why);
    }
  });
});

describe('Up Rough Ting: output Drive, sidechain and Effect Solo', () => {
  it('reach the engine as their own controls of the master block, with the value that was set', async () => {
    const { upRoughTingValues } = await import('../UpRoughTingSynth');
    const set: Record<string, number> = { masterDrive: 200, masterSpeed: 40, duckSource: 13, duckTargets: 6, duckLength: 90, duckShape: 30, effectSolo: 1 };
    let config: UpRoughTingConfig = {};
    for (const [key, value] of Object.entries(set)) config = withTingValue(config, 'master', 0, key, value);
    const sent = upRoughTingValues(config);
    for (const [key, value] of Object.entries(set)) {
      const id = UP_ROUGH_TING_PARAMS.master.findIndex((p) => p.key === key);
      expect(id, key).toBeGreaterThanOrEqual(0);
      expect(sent.find((v) => v[0] === 2 && v[1] === 0 && v[2] === id)?.[3], key).toBe(value);
    }
  });
});
