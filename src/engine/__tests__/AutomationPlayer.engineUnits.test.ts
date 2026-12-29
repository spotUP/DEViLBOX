/** KNOBSTORE-LEFT: page lanes sent their 0-1 value to synths that take engine units: a Calf Mono cutoff lane did nothing, an FC vibrato lane was off. */
import { beforeEach, expect, it, vi } from 'vitest';

const now = vi.hoisted(() => ({ synth: {} as object, type: '' }));
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({
    instruments: new Map([[1 << 16, now.synth]]), instancesOf: () => [now.synth], getInstrumentSynthType: () => now.type,
  }),
}));

import { AutomationPlayer } from '@/engine/AutomationPlayer';
import { CalfMonoSynthImpl } from '@/engine/calf-mono/CalfMonoSynth';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { DEFAULT_FC, type InstrumentConfig } from '@typedefs/instrument';
import type { Pattern } from '@typedefs';

const set = vi.fn();
beforeEach(() => set.mockClear());

function playLane(synthType: string, synth: object, sound: object, parameter: string, value: number): AutomationPlayer {
  Object.assign(now, { synth, type: synthType });
  const stored = { id: 1, name: 'x', type: 'synth', synthType, effects: [], volume: -12, pan: 0, ...sound };
  useInstrumentStore.setState({ instruments: [stored as unknown as InstrumentConfig] });
  const player = new AutomationPlayer();
  player.setAutomationData({ p: { 0: { [parameter]: {
    id: 'l', patternId: 'p', channelIndex: 0, parameter, mode: 'curve', interpolation: 'linear', enabled: true, points: [{ row: 0, value }],
  } } } });
  player.setPattern({ id: 'p', length: 1, channels: [{ instrumentId: 1, rows: [{ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }] }] } as unknown as Pattern);
  player.processPatternRow(0);
  return player;
}
const wrapper = { set, output: { connect() {}, disconnect() {}, numberOfOutputs: 1 } };

it.each(['FCSynth', 'FutureComposerWasmSynth'])('a vibrato lane of a %s sends the depth of the format, 0-63, and gives the stored one back on stop', (type) => {
  const player = playLane(type, wrapper, { fc: { ...DEFAULT_FC, vibDepth: 9 } }, 'fc.vibDepth', 1);
  expect(set).toHaveBeenLastCalledWith('vibDepth', 63);
  player.releaseLanes();
  expect(set).toHaveBeenLastCalledWith('vibDepth', 9);
});

it('a Hippel CoSo vibrato lane reaches the synth under the name it knows', () => {
  playLane('HippelCoSoSynth', wrapper, { hippelCoso: { vibDepth: 3 } }, 'hippelcoso.vibratoDepth', 1);
  expect(set).toHaveBeenLastCalledWith('vibDepth', 255);
});

it('a Calf Mono cutoff lane reaches the engine in Hz, and the stored cutoff comes back on stop', () => {
  const synth = Object.create(CalfMonoSynthImpl.prototype) as CalfMonoSynthImpl;
  const setParam = vi.fn();
  Object.assign(synth, { ready: true, config: { cutoff: 1000 }, pendingOverrides: {}, setParam, output: wrapper.output });
  const player = playLane('CalfMono', synth, { calfMono: { cutoff: 1000 } }, 'calfmono.cutoff', 1);
  expect(setParam.mock.lastCall?.[1]).toBeCloseTo(16000, 0);
  player.releaseLanes();
  expect(setParam.mock.lastCall?.[1]).toBeCloseTo(1000, 0);
});

it('a modulator on a Calf Mono knob sends Hz too', () => {
  const synth = { ...wrapper };
  const stored = { id: 1, synthType: 'CalfMono', calfMono: { cutoff: 1000 } } as unknown as InstrumentConfig;
  new AutomationPlayer().sendModulation(synth, stored, [['calfmono.cutoff', 1]]);
  expect(set).toHaveBeenLastCalledWith('cutoff', 16000);
});
