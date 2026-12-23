/** Macros and modulators on a Wobble Bass, through the store, the player and the live synth; the stored sound never moves. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Sound = { filter: { cutoff: number }; distortion: number; formant: { morph: number } };
const applyConfig = vi.hoisted(() => vi.fn());
const synth = vi.hoisted(() => ({ applyConfig, output: { connect() {}, disconnect() {}, numberOfOutputs: 1 } }));
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({
    instruments: new Map([[1 << 16, synth]]), instancesOf: (id: number) => (id === 1 ? [synth] : []), getInstrumentSynthType: () => 'WobbleBass',
  }),
}));

import { getAutomationPlayer } from '@/engine/AutomationPlayer';
import { getManualOverrideManager } from '@/engine/ManualOverrideManager';
import { updateComplexSynthParameters } from '@/engine/tone/SynthParameterUpdates';
import { toneParameterEdit, toneParameterValue } from '@/engine/tone/toneParameterPath';
import { knobLaneMoves, routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import {
  addModulator, removeModulationRoute, removeModulator, setMacroValue, setModulationRoute, updateModulator, writeModulators,
} from '@/stores/instrumentModulators';
import { DEFAULT_WOBBLE_BASS, type InstrumentConfig } from '@typedefs/instrument';
import type { Pattern } from '@typedefs';
import { modulationClock, modulationNoteOn, readModulation } from '../modulationState';

const CUTOFF = 'wobblebass.filter.cutoff';
const DRIVE = 'wobblebass.distortion';
const MORPH = 'wobblebass.formant.morph';
const base = { id: 1, name: 'Bass', type: 'synth', synthType: 'WobbleBass', effects: [], volume: -12, pan: 0, wobbleBass: structuredClone(DEFAULT_WOBBLE_BASS) } as unknown as InstrumentConfig;
/** A Wobble Bass with these knobs at these places. */
const bassWith = (knobs: Record<string, number>): InstrumentConfig =>
  Object.entries(knobs).reduce((c, [name, value]) => ({ ...c, ...toneParameterEdit(c, name, value) }), base);
const stored = () => useInstrumentStore.getState().instruments[0];
/** Where a knob stands on the sounding synth. */
const heard = (name: string): number => {
  const sound = applyConfig.mock.lastCall![0] as Sound;
  return toneParameterValue({ ...base, wobbleBass: sound } as unknown as InstrumentConfig, name)!;
};
const lanes = (values: Record<string, number>): Parameters<typeof player.setAutomationData>[0] => ({ p: { 0: Object.fromEntries(Object.entries(values).map(([parameter, value]) => [parameter, {
  id: parameter, patternId: 'p', channelIndex: 0, parameter, mode: 'curve', interpolation: 'linear', enabled: true, points: [{ row: 0, value }],
}])) } }) as never;
const player = getAutomationPlayer();
const playRow = (values: Record<string, number>) => {
  player.setAutomationData(lanes(values));
  player.setPattern({ id: 'p', length: 1, channels: [{ instrumentId: 1, rows: [{ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }] }] } as unknown as Pattern);
  player.processPatternRow(0);
};

let now = 0;
beforeEach(() => {
  vi.useFakeTimers();
  now = 0;
  modulationClock.now = () => now;
  modulationClock.bpm = () => 120;
  useInstrumentStore.setState({ instruments: [bassWith({ [CUTOFF]: 0.25, [DRIVE]: 0.5, [MORPH]: 0.5 })] });
  useHistoryStore.getState().clearHistory();
  applyConfig.mockClear();
});
afterEach(() => {
  player.releaseLanes();
  useInstrumentStore.setState({ instruments: [] });
  getManualOverrideManager().clearAll();
  vi.useRealTimers();
});
const run = (seconds: number) => { now += seconds; vi.advanceTimersByTime(20); };

it('one macro moves two knobs, up and down, and the stored sound stays', () => {
  const sound = stored().wobbleBass;
  setModulationRoute(1, 'macro1', CUTOFF, 0.5);
  setModulationRoute(1, 'macro1', DRIVE, -1);
  setMacroValue(1, 'macro1', 0.4);
  expect(heard(CUTOFF)).toBeCloseTo(0.45, 1);
  expect(heard(DRIVE)).toBeCloseTo(0.1, 1);
  expect(stored().wobbleBass).toBe(sound);
  removeModulationRoute(1, 'macro1', DRIVE);
  expect(heard(DRIVE)).toBeCloseTo(0.5, 2);
  expect(heard(CUTOFF)).toBeCloseTo(0.45, 1);
});

it('adds to a lane, keeps other lanes while the macro turns, and leaves the macro when the lane is released', () => {
  setModulationRoute(1, 'macro1', CUTOFF, 0.25);
  playRow({ [CUTOFF]: 0.5, [MORPH]: 0.9 });
  setMacroValue(1, 'macro1', 1);
  expect(heard(CUTOFF)).toBeCloseTo(0.75, 1);
  expect(heard(MORPH)).toBeCloseTo(0.9, 1);
  player.releaseLanes();
  expect(heard(CUTOFF)).toBeCloseTo(0.5, 1);
  expect(heard(MORPH)).toBeCloseTo(0.5, 1);
});

it('a macro lane plays the macro and gives it back', () => {
  setModulationRoute(1, 'macro1', CUTOFF, 0.5);
  playRow({ 'macro.macro1': 1 });
  expect(heard(CUTOFF)).toBeCloseTo(0.75, 1);
  expect(stored().modulators!.sources[0]).toMatchObject({ value: 0 });
  player.releaseLanes();
  expect(heard(CUTOFF)).toBeCloseTo(0.25, 1);
});

it('a drag of any knob never sounds without the macro, before and after the store has it', () => {
  setModulationRoute(1, 'macro1', CUTOFF, 0.5);
  setMacroValue(1, 'macro1', 1);
  applyConfig.mockClear();
  const dragged = bassWith({ [CUTOFF]: 0.4, [DRIVE]: 0.8, [MORPH]: 0.5 }).wobbleBass!;
  updateComplexSynthParameters({ instruments: new Map([[1, synth]]), instrumentIdFromKey: () => 1 } as never, 1, dragged);
  expect(heard(CUTOFF)).toBeCloseTo(0.9, 1);
  useInstrumentStore.setState((s) => ({ instruments: s.instruments.map((i) => ({ ...i, wobbleBass: dragged })) }));
  for (const [sound] of applyConfig.mock.calls as Array<[Sound]>) {
    expect(toneParameterValue({ ...base, wobbleBass: sound } as unknown as InstrumentConfig, CUTOFF)).toBeCloseTo(0.9, 1);
  }
  expect(heard(DRIVE)).toBeCloseTo(0.8, 1);
});

it('an LFO in time with the song runs while stopped, sends nothing when still, and stops when it is removed', () => {
  const id = addModulator(1, 'lfo')!;
  updateModulator(1, id, 'lfo', { shape: 'square', sync: '1/4' }); // two swings a second at 120
  setModulationRoute(1, id, CUTOFF, 0.25);
  run(0.1);
  expect(heard(CUTOFF)).toBeCloseTo(0.5, 1);
  const sent = applyConfig.mock.calls.length;
  run(0.05);
  expect(applyConfig).toHaveBeenCalledTimes(sent);
  run(0.2);
  expect(heard(CUTOFF)).toBeCloseTo(0, 1);
  expect(readModulation(stored(), CUTOFF)).toEqual({ under: expect.closeTo(0.25, 2), low: expect.closeTo(0, 2), high: expect.closeTo(0.5, 2), now: expect.closeTo(0, 2) });
  removeModulator(1, id);
  expect(heard(CUTOFF)).toBeCloseTo(0.25, 2);
  expect(vi.getTimerCount()).toBe(0);
});

it('a note starts the envelope, also one that is planned ahead', () => {
  const id = addModulator(1, 'envelope')!;
  updateModulator(1, id, 'envelope', { attackMs: 0, decayMs: 1000 });
  setModulationRoute(1, id, CUTOFF, 0.5);
  modulationNoteOn(1, synth, 0.1);
  run(0.05);
  expect(readModulation(stored(), CUTOFF)!.now).toBeCloseTo(0.25, 1);
  run(0.05);
  expect(heard(CUTOFF)).toBeCloseTo(0.75, 1);
  run(0.5);
  expect(heard(CUTOFF)).toBeCloseTo(0.5, 1);
});

it('undo and redo bring back routes and one step per drag, and leave the knobs alone', () => {
  setModulationRoute(1, 'macro1', CUTOFF, 0.5);
  for (const v of [0.2, 0.6, 1]) setMacroValue(1, 'macro1', v, 'drag1');
  expect(useHistoryStore.getState().undoStack).toHaveLength(2);
  const dragged = bassWith({ [CUTOFF]: 0.25, [DRIVE]: 0.9 }).wobbleBass!;
  useInstrumentStore.setState((s) => ({ instruments: s.instruments.map((i) => ({ ...i, wobbleBass: dragged })) }));
  const { undoEdit, redoEdit } = useTrackerStore.getState();
  undoEdit();
  expect(stored().modulators!.sources[0]).toMatchObject({ value: 0 });
  expect(stored().wobbleBass).toEqual(dragged);
  undoEdit();
  expect('modulators' in stored()).toBe(false);
  expect(heard(CUTOFF)).toBeCloseTo(0.25, 1);
  redoEdit();
  redoEdit();
  expect(heard(CUTOFF)).toBeCloseTo(0.75, 1);
});

it('a controller turns a macro, and the turn can be recorded as a lane', () => {
  setModulationRoute(1, 'macro2', CUTOFF, 1);
  const before = stored();
  routeParameterToEngine('macro.macro2', 0.5, 1);
  expect(knobLaneMoves(before, stored())).toEqual([{ param: 'macro.macro2', value: 0.5 }]);
  expect(heard(CUTOFF)).toBeCloseTo(0.75, 1);
});

it('an instrument without macros saves and sends exactly as before', () => {
  const instrument = stored();
  const saved = JSON.stringify(instrument);
  const block = { ...instrument.wobbleBass! };
  updateComplexSynthParameters({ instruments: new Map([[1, synth]]), instrumentIdFromKey: () => 1 } as never, 1, block);
  expect(applyConfig.mock.lastCall![0]).toBe(block); // the very object: nothing was put into it
  modulationNoteOn(1, synth, 0);
  vi.advanceTimersByTime(1000);
  expect(applyConfig).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
  playRow({ [CUTOFF]: 0.5 });
  expect(heard(CUTOFF)).toBeCloseTo(0.5, 2);
  player.releaseLanes();
  expect(applyConfig).toHaveBeenCalledTimes(3);
  expect(stored()).toBe(instrument);
  expect(JSON.stringify(stored())).toBe(saved);
  writeModulators(1, undefined);
  expect(JSON.stringify(stored())).toBe(saved);
});
