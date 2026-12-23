/** Playback stopped, but a Wobble Bass kept the last value of its lanes: the knob on screen and the sound disagreed. */
import { expect, it, vi } from 'vitest';

const applyConfig = vi.hoisted(() => vi.fn());
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({
    instruments: new Map([[1 << 16, synth]]), instancesOf: () => [synth], getInstrumentSynthType: () => 'WobbleBass',
  }),
}));
const synth = { applyConfig, output: { connect() {}, disconnect() {}, numberOfOutputs: 1 } };

import { AutomationPlayer } from '@/engine/AutomationPlayer';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { DEFAULT_WOBBLE_BASS, type InstrumentConfig } from '@typedefs/instrument';
import type { Pattern } from '@typedefs';

it('a lane holds the sounding synth and gives the stored knob back on stop', () => {
  // The song stores no formant section, as an old song does: the synth must still leave the held value.
  const { formant: _formant, ...wobbleBass } = DEFAULT_WOBBLE_BASS;
  const stored = { id: 1, name: 'Bass', type: 'synth', synthType: 'WobbleBass', effects: [], volume: -12, pan: 0, wobbleBass };
  useInstrumentStore.setState({ instruments: [stored as unknown as InstrumentConfig] });
  const player = new AutomationPlayer();
  player.setAutomationData({ p: { 0: { 'wobblebass.formant.morph': {
    id: 'l', patternId: 'p', channelIndex: 0, parameter: 'wobblebass.formant.morph', mode: 'curve', interpolation: 'linear', enabled: true, points: [{ row: 0, value: 0.75 }],
  } } } });
  player.setPattern({ id: 'p', length: 1, channels: [{ instrumentId: 1, rows: [{ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }] }] } as unknown as Pattern);
  player.processPatternRow(0);
  expect(applyConfig.mock.lastCall?.[0].formant.morph).toBe(75);
  expect(useInstrumentStore.getState().instruments[0]).toBe(stored);
  player.releaseLanes();
  expect(applyConfig).toHaveBeenCalledTimes(2);
  expect(applyConfig.mock.lastCall?.[0].formant).toEqual(DEFAULT_WOBBLE_BASS.formant);
  player.releaseLanes();
  expect(applyConfig).toHaveBeenCalledTimes(2);
});
