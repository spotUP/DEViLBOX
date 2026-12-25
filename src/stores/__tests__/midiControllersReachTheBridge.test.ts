/** The mod wheel and the sustain pedal from MIDI input reach a VST bridge synth; its controlChange() had no caller. */
import { expect, it, vi } from 'vitest';

const live: unknown[] = [];
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({ instancesOf: () => live }) }));

it('hands every controller of the MIDI target instrument to midiController()', async () => {
  const { forwardRawMidi } = await import('@/stores/useMIDIStore');
  const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
  const state = useInstrumentStore.getState();
  state.setCurrentInstrument(state.createInstrument({ synthType: 'OBXf' } as never));
  const synth = { midiController: vi.fn() };
  live.push(synth, {}, null);
  forwardRawMidi(0xB0, 64, 127);
  forwardRawMidi(0xB3, 1, 40);
  forwardRawMidi(0xD0, 90, 0);
  expect(synth.midiController.mock.calls).toEqual([[64, 127], [1, 40]]);
}, 60000);
