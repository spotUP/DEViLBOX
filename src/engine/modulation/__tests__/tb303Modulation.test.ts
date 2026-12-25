/**
 * Macros and modulators on the TB-303 and the two Aggressor 3o3 types, through the store, the player and the real synth
 * classes, down to the values their worklets receive. The stored sound never moves.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const live = vi.hoisted(() => ({ synth: null as object | null, type: 'TB303' }));
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({
    instruments: new Map([[1 << 16, live.synth]]), instancesOf: (id: number) => (id === 1 && live.synth ? [live.synth] : []),
    getInstrumentSynthType: () => live.type,
  }),
}));

import { BuzzmachineGenerator } from '@/engine/buzzmachines/BuzzmachineGenerator';
import { BuzzmachineType } from '@/engine/buzzmachines/BuzzmachineEngine';
import { DB303Synth } from '@/engine/db303/DB303Synth';
import { modulationTargets } from '@/hooks/useInstrumentModulators';
import { addModulator, setMacroValue, setModulationRoute } from '@/stores/instrumentModulators';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { DEFAULT_TB303, type InstrumentConfig, type SynthType } from '@typedefs/instrument';
import { modulationClock } from '../modulationState';

const TYPES = ['TB303', 'Buzz3o3', 'Buzz3o3DF'] as const;
/** Away from their defaults, so a wrong range shows. The two decays are one worklet value, and the last one moved wins. */
const KNOBS = {
  tuning: 0.7, volume: 0.9, overdrive: { amount: 40 }, delay: { ...DEFAULT_TB303.delay!, enabled: true, time: 6, mix: 0.3 },
  devilFish: { ...DEFAULT_TB303.devilFish!, normalDecay: 0.5 },
};
let now = 0;
const run = (seconds: number) => { now += seconds; vi.advanceTimersByTime(20); };

/** The real synth class without its audio node; `sent` holds what the worklet received, by parameter. */
function open(type: SynthType): { sent: Map<string, number[]>; config: InstrumentConfig } {
  const sent = new Map<string, number[]>();
  const receive = (name: string, value: number) => sent.set(name, [...(sent.get(name) ?? []), value]);
  const config = { id: 1, name: 'Acid', type: 'synth', synthType: type, effects: [], volume: -12, pan: 0, tb303: { ...structuredClone(DEFAULT_TB303), ...KNOBS } } as unknown as InstrumentConfig;
  live.type = type;
  if (type === 'TB303') {
    const synth = Object.create(DB303Synth.prototype) as DB303Synth;
    Object.assign(synth, {
      workletNode: { port: { postMessage: (m: { type: string; paramId: string; value: number }) => { if (m.type === 'setParameter') receive(m.paramId, m.value); } } },
      _disposed: false, _pendingParams: [], _sentParams: new Map(),
    });
    synth.applyConfig(config.tb303!);
    live.synth = synth;
  } else {
    const synth = Object.create(BuzzmachineGenerator.prototype) as BuzzmachineGenerator;
    Object.defineProperties(synth, Object.getOwnPropertyDescriptors({ is303Style: () => true, machineType: BuzzmachineType.OOMEK_AGGRESSOR_DF, // both types run this machine
     
      overdrive: {}, updateOverdriveCurve: () => {}, overdriveWet: { gain: { set value(v: number) { receive('drive', v); } } },
      set filterTrackingAmount(v: number) { receive('tracking', v); }, setParameter: (index: number, value: number) => receive(String(index), value) }));
    synth.applyTB303Config(config.tb303!);
    live.synth = synth;
  }
  useInstrumentStore.setState({ instruments: [config] });
  return { sent, config };
}
const last = (sent: Map<string, number[]>) => Object.fromEntries([...sent].map(([name, values]) => [name, values.at(-1)!]));

beforeEach(() => {
  vi.useFakeTimers();
  now = 0;
  modulationClock.now = () => now;
  modulationClock.bpm = () => 120;
});
afterEach(() => {
  useInstrumentStore.setState({ instruments: [] });
  live.synth = null;
  vi.useRealTimers();
});

it.each(TYPES)('an LFO on the cutoff of a %s keeps moving the cutoff the worklet receives', (type) => {
  const { sent } = open(type);
  const sound = useInstrumentStore.getState().instruments[0].tb303;
  addModulator(1, 'lfo');
  const lfo = useInstrumentStore.getState().instruments[0].modulators!.sources.find((s) => s.kind === 'lfo')!;
  sent.clear();
  setModulationRoute(1, lfo.id, type === 'TB303' ? 'tb303.cutoff' : 'buzz3o3.filter.cutoff', 0.4);
  for (let i = 0; i < 40; i++) run(0.037);
  const cutoffs = sent.get(type === 'TB303' ? 'cutoff' : '1') ?? [];
  expect(new Set(cutoffs).size).toBeGreaterThan(5);
  expect(useInstrumentStore.getState().instruments[0].tb303).toEqual(sound);
});

it.each(TYPES)('every knob in the list of a %s moves the worklet, and starts from where the knob stands', (type) => {
  const faults: string[] = [];
  // The Aggressor takes whole numbers, so a knob between two of them may round the other way
  const slack = (at: number) => (type === 'TB303' ? 0.011 * Math.max(1, Math.abs(at)) : 1);
  const targets = modulationTargets(open(type).config);
  expect(targets.length).toBeGreaterThan(5);
  for (const { parameter } of targets) {
    const { sent } = open(type);
    const before = last(sent);
    setModulationRoute(1, 'macro1', parameter, 1);
    for (const [name, value] of Object.entries(last(sent))) {
      if (Math.abs(value - before[name]) > slack(before[name])) faults.push(`${parameter}: at rest ${name} jumps ${before[name]} -> ${value}`);
    }
    const count = () => [...sent.values()].flat().length;
    setModulationRoute(1, 'macro1', parameter, -1);
    const start = count();
    for (const turn of [0.3, 0.6, 1]) setMacroValue(1, 'macro1', turn);
    setModulationRoute(1, 'macro1', parameter, 1);
    if (count() === start) faults.push(`${parameter}: moves nothing`);
  }
  expect(faults).toEqual([]);
});
