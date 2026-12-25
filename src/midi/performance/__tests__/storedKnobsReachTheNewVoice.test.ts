/**
 * Knobs that only moved the running synth are now in the instrument. This follows each stored turn one step further, to
 * what the synth is built from when the song is opened again: the uploaded bytes, the song file or the voice options.
 */
import { it, expect, vi } from 'vitest';
import { DEFAULT_DRUM_MACHINE, type InstrumentConfig, type SynthType } from '@typedefs/instrument';

const live = new Map<number, Record<string, unknown>>();
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ instruments: live }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

import { useInstrumentStore } from '@/stores';
import { routeEngineUpdate } from '@/stores/useInstrumentStore';
import { createDefaultInstrument } from '@/stores/instrument/presetOps';
import { applySynthTypeDefaults } from '@/stores/instrument/synthTypeDefaults';
import { encodeFurnaceInstrument } from '@/lib/export/FurnaceInstrumentEncoder';
import { buildJamBytes } from '@/lib/export/jamExport';
import { serializeRobHubbardConfig } from '@engine/robhubbard/RobHubbardSynth';
import { tb303OverdriveToParams } from '@engine/db303/overdriveParams';
import { FurnaceDispatchSynth } from '@engine/furnace-dispatch/FurnaceDispatchSynth';
import { DivCmd, FurnaceDispatchPlatform as P } from '@engine/furnace-dispatch/FurnaceDispatchEngine';
import { dwOwnVoice } from '@engine/davidwhittaker/dwKeyNote';
import { routeParameterToEngine } from '../parameterRouter';

let frames: FrameRequestCallback[] = [];
vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
vi.stubGlobal('fetch', () => new Promise(() => {}));

function turned(type: SynthType, id: string, to: number, change: (i: InstrumentConfig) => void = () => {}) {
  const set = vi.fn();
  live.clear();
  live.set((1 << 16) | 0xffff, { set });
  const fresh = createDefaultInstrument(1);
  applySynthTypeDefaults(fresh, type, false);
  change(fresh);
  useInstrumentStore.setState({ instruments: [structuredClone(fresh)], currentInstrumentId: 1 });
  routeParameterToEngine(id, to, 1);
  const run = frames; frames = []; run.forEach((f) => f(0));
  return { fresh, after: useInstrumentStore.getState().instruments[0], set };
}

const SID_KNOBS = ['cutoff', 'resonance', 'fineDuty', 'filterMode', 'duty'];
it.each([
  ...(['FurnaceC64', 'FurnaceSID6581', 'FurnaceSID8580'] as SynthType[]).flatMap((type) => SID_KNOBS.map((key): [SynthType, string] => [type, key])),
  ['FurnaceNES', 'duty'], ['FurnaceGB', 'duty'],
] as Array<[SynthType, string]>)('%s %s is in the bytes the chip gets, and still moves the running note', (type, key) => {
  const [low, high] = [0, 1].map((to) => turned(type, `furnace.${key}`, to));
  expect(encodeFurnaceInstrument(high.after.furnace!)).not.toEqual(encodeFurnaceInstrument(low.after.furnace!));
  expect(high.set).toHaveBeenCalledWith(key, 1);
});

it('the SID filter mode and waveform store the bits of the live command', () => {
  const mode = turned('FurnaceC64', 'furnace.filterMode', 5 / 7, (i) => { Object.assign(i.furnace!.c64!, { lp: false, bp: true, hp: false }); }).after.furnace!.c64;
  expect(mode).toMatchObject({ filterLP: true, filterBP: false, filterHP: true, bp: false, duty: 2048 });
  expect(turned('FurnaceC64', 'furnace.duty', 1 / 3).after.furnace!.c64).toMatchObject({ triOn: true, sawOn: false, pulseOn: false, noiseOn: false });
});

it('the duty knob keeps the other macros, and leaves a duty animation alone', () => {
  const volume = { code: 0, type: 0, data: [15, 8], loop: -1, release: -1, mode: 0 };
  const { after } = turned('FurnaceNES', 'furnace.duty', 1, (i) => { i.furnace!.macros = [volume]; });
  expect(after.furnace!.macros).toEqual([volume, { code: 2, type: 0, data: [3], loop: -1, release: -1, mode: 0 }]);
  const animated = [{ ...volume, code: 2, data: [0, 1, 2] }];
  expect(turned('FurnaceNES', 'furnace.duty', 1, (i) => { i.furnace!.macros = animated; }).after.furnace!.macros).toEqual(animated);
});

it('the live duty knob sends the command that NES and Game Boy pulse channels read', () => {
  const sent = (platformType: number, currentChannel: number) => {
    const dispatch = vi.fn();
    FurnaceDispatchSynth.prototype.set.call({ currentChannel, chipKey: platformType, platformType, engine: { dispatch } } as unknown as FurnaceDispatchSynth, 'duty', 1);
    return dispatch.mock.calls[0].slice(0, 3);
  };
  expect(sent(P.NES, 0)).toEqual([DivCmd.STD_NOISE_MODE, 0, 3]);
  expect(sent(P.GB, 1)).toEqual([DivCmd.STD_NOISE_MODE, 1, 3]);
  expect(sent(P.GB, 2)).toEqual([DivCmd.WAVE, 2, 3]);
});

it('the TB-303 distortion knob is the overdrive the voice starts with', () => {
  expect(tb303OverdriveToParams(turned('TB303', 'tb303.distortion', 0.4).after.tb303!.overdrive!).amount).toBeCloseTo(0.4);
});

it('the JamCracker switches are in the song file, and agree with the flags', () => {
  const file = (id: string, to: number) => {
    const { after } = turned('JamCrackerSynth', id, to);
    return { config: after.jamCracker!, bytes: buildJamBytes({ instruments: [after], patterns: [], songPositions: [] }).bytes };
  };
  expect(file('jamcracker.hasLoop', 0).config).toMatchObject({ flags: 2, isAM: true, hasLoop: false });
  expect(file('jamcracker.isAM', 0).config).toMatchObject({ flags: 1, isAM: false, hasLoop: true });
  for (const id of ['jamcracker.hasLoop', 'jamcracker.isAM']) expect(file(id, 0).bytes).not.toEqual(file(id, 1).bytes);
});

it('the Rob Hubbard relative period is in the bytes the replayer gets', () => {
  const [low, high] = [0, 1].map((to) => turned('RobHubbardSynth', 'robhubbard.relative', to).after.robHubbard!);
  expect(new Uint8Array(serializeRobHubbardConfig(high))).not.toEqual(new Uint8Array(serializeRobHubbardConfig(low)));
});

it('the other knobs land on the field the synth is built from, in its units', () => {
  expect(turned('Monique', 'monique.envAttack', 0.7).after.monique!.env4Attack).toBeCloseTo(0.7);
  expect(turned('Monique', 'monique.envRelease', 0.7).after.monique!.env4Release).toBeCloseTo(0.7);
  expect(turned('SymphonieSynth', 'symphonie.loopStart', 0.5).after.symphonie!.loopStart).toBe(3276800);
  expect(turned('SymphonieSynth', 'symphonie.loopLen', 1).after.symphonie!.loopLen).toBe(6553600);
  expect(turned('DrumMachine', 'drummachine.kick.tune', 1).after.drumMachine!.kick!.pitch).toBe(100);
  expect(turned('DrumMachine', 'drummachine.snare.tune', 0).after.drumMachine!.snare!.pitch).toBe(100);
  // A new DrumMachine has no block: the turn starts from the defaults its voice uses.
  const { after } = turned('DrumMachine', 'drummachine.tone', 0.25);
  expect(after.drumMachine!.kick).toEqual({ ...DEFAULT_DRUM_MACHINE.kick, tone: 25 });
  expect(after.drumMachine!.drumType).toBe(DEFAULT_DRUM_MACHINE.drumType);
  expect(turned('ChipSynth', 'chipsynth.waveform', 1).after.chipSynth!.channel).toBe('noise');
  expect(turned('ChipSynth', 'chipsynth.waveform', 0).after.chipSynth!.channel).toBe('pulse1');
  expect(turned('ChipSynth', 'chipsynth.arpSpeed', 1).after.chipSynth!.arpeggio!.speed).toBe(48);
});

it('another ChipSynth channel makes a new voice, other edits do not', () => {
  const engine = { updateComplexSynthParameters: vi.fn() } as unknown as Parameters<typeof routeEngineUpdate>[0];
  const prev = turned('ChipSynth', 'chipsynth.waveform', 0).after;
  const edit = (chipSynth: InstrumentConfig['chipSynth']) => routeEngineUpdate(engine, 1, { ...prev, chipSynth }, { chipSynth }, prev);
  expect(edit({ ...prev.chipSynth!, channel: 'noise' })).toBeNull();
  expect(edit({ ...prev.chipSynth!, bitDepth: 4 })).toBe('done');
});

it('the Relative knob of David Whittaker tunes the key over its whole turn', () => {
  const tunes = [0, 0.25, 0.75, 1].map((to) => dwOwnVoice(turned('DavidWhittakerSynth', 'davidwhittaker.relative', to).after.davidWhittaker!).tune);
  expect(tunes).toEqual([64, 560, 1552, 2048]);
});
