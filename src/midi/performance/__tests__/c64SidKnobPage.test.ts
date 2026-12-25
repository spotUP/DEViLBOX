/**
 * A C64SID instrument is a label of one voice of the tune, or, with a decoded sound from a SID import, a patch the
 * Furnace SID plays. The label showed the filter, waveform, volume and pan knobs of the patch, and none did anything;
 * the knobs of the patch were heard and then missing from the saved song.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

const engine = vi.hoisted(() => ({ instruments: new Map(), instancesOf: () => [], updateFurnaceInstrument: vi.fn(), invalidateInstrument: vi.fn() }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy(engine, { get: (t, k) => (k in t ? (t as unknown as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

import { DEFAULT_FURNACE } from '@typedefs/instrument';
import { setupInstrumentSelectionSync } from '@/midi/instrumentSelectionWiring';
import { modulationTargets } from '@/hooks/useInstrumentModulators';
import { getAutomatableParamsForChannel } from '@/hooks/useChannelAutomationParams';
import { updateFurnaceInstrument } from '@engine/tone/SynthParameterUpdates';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useMIDIStore } from '@/stores/useMIDIStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { routeParameterToEngine } from '../parameterRouter';
import { getNKSParametersForSynth } from '../synthParameterMaps';

let frames: FrameRequestCallback[] = [];
vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
const runFrames = () => { const run = frames; frames = []; run.forEach((f) => f(0)); };

const label = { id: 1, name: 'Voice 1', type: 'synth', synthType: 'C64SID', effects: [], volume: -12, pan: 0 } as unknown as InstrumentConfig;
const patch: InstrumentConfig = {
  ...label, name: 'Lead',
  furnace: { ...DEFAULT_FURNACE, chipType: 3, c64: {
    triOn: false, sawOn: false, pulseOn: true, noiseOn: false, a: 0, d: 8, s: 8, r: 4, duty: 100, ringMod: false, oscSync: false,
    toFilter: true, filterCutoff: 100, filterResonance: 1, filterLP: true, filterBP: false, filterHP: false,
  } as NonNullable<InstrumentConfig['furnace']>['c64'] },
};
const PATCH_KNOBS = ['cutoff', 'resonance', 'filterMode', 'fineDuty', 'volume', 'panning', 'duty'].map((k) => `furnace.${k}`);
const current = () => useInstrumentStore.getState().instruments[0];
const show = (instrument: InstrumentConfig) => useInstrumentStore.setState({ instruments: [structuredClone(instrument)], currentInstrumentId: 1 });
const midiKnobs = async () => { await Promise.resolve(); return useMIDIStore.getState().nksKnobAssignments.map((k) => k.param); };
const lanes = () => {
  const [pattern] = structuredClone(useTrackerStore.getState().patterns);
  pattern.channels[0].instrumentId = 1;
  useTrackerStore.setState({ patterns: [pattern], currentPatternIndex: 0 });
  return getAutomatableParamsForChannel(0, 0).map((p) => p.key).filter((k) => k.startsWith('furnace.'));
};

beforeEach(() => { runFrames(); vi.clearAllMocks(); });

it('offers a voice label only the Speed of the tune, and a decoded sound all its knobs', async () => {
  show(label);
  const stop = setupInstrumentSelectionSync();
  expect(getNKSParametersForSynth('C64SID').map((p) => p.id)).toEqual(['c64sid.playbackRate']);
  // Speed is not automatable, and the hardware row leaves such knobs out: the master effect knobs stand in
  expect((await midiKnobs()).filter((k) => !k.startsWith('masterFx.'))).toEqual([]);
  expect(lanes()).toEqual([]);
  expect(modulationTargets(current()).map((t) => t.parameter)).not.toContain('furnace.volume');

  // The same instrument gets its sound: the knobs follow, without another selection
  show(patch);
  expect(await midiKnobs()).toEqual(PATCH_KNOBS);
  expect(lanes()).toEqual(PATCH_KNOBS);
  expect(modulationTargets(current()).map((t) => t.parameter)).toEqual(expect.arrayContaining(['furnace.cutoff', 'furnace.resonance', 'furnace.fineDuty']));
  stop();
});

it.each([
  ['furnace.cutoff', { filterCutoff: 2047 }],
  ['furnace.resonance', { filterResonance: 15 }],
  ['furnace.fineDuty', { duty: 4095 }],
  ['furnace.filterMode', { filterLP: true, filterBP: true, filterHP: true }],
  ['furnace.duty', { triOn: true, sawOn: true, pulseOn: false, noiseOn: false }],
])('%s of a decoded sound is stored, and the running voice takes it without a rebuild', (knob, stored) => {
  show(patch);
  routeParameterToEngine(knob, 1, 1);
  runFrames();
  expect(current().furnace?.c64).toEqual({ ...patch.furnace!.c64, ...stored });
  expect(engine.updateFurnaceInstrument).toHaveBeenCalledWith(1, expect.objectContaining({ synthType: 'C64SID' }));
  expect(engine.invalidateInstrument).not.toHaveBeenCalled();
});

it('uploads the edited decoded sound to the running voice', () => {
  const uploadInstrumentFromConfig = vi.fn(async () => {});
  const ctx = { instruments: new Map([[7, { uploadInstrumentFromConfig }]]), instrumentIdFromKey: () => 1, invalidateInstrument: vi.fn() };
  updateFurnaceInstrument(ctx as unknown as Parameters<typeof updateFurnaceInstrument>[0], 1, patch);
  expect(uploadInstrumentFromConfig).toHaveBeenCalledWith(patch.furnace, 'Lead');
});
