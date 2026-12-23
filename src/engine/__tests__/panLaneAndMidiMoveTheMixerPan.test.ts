/** A pan lane and a MIDI pan knob move the channel's mixer pan; both used to write a pan no playing channel reads. */
import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ pan: vi.fn(), songPan: vi.fn() }));
vi.mock('@/engine/ToneEngine', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  getToneEngine: () => ({ instancesOf: () => [], setMixerChannelPan: h.pan, setChannelPan: h.songPan }),
}));

import { AutomationPlayer } from '@/engine/AutomationPlayer';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { useCursorStore } from '@/stores/useCursorStore';
import { useMixerStore } from '@/stores/useMixerStore';
import type { Pattern } from '@typedefs';

it('a pan lane moves the mixer pan, and stop gives it back to the knob', () => {
  useMixerStore.setState((s) => ({ channels: s.channels.map((c, i) => (i === 0 ? { ...c, pan: 0.5 } : c)) }));
  const player = new AutomationPlayer();
  player.setAutomationData({ p1: { 0: { 'mixer.pan': {
    id: 'l', patternId: 'p1', channelIndex: 0, parameter: 'mixer.pan', mode: 'curve', interpolation: 'linear', enabled: true, points: [{ row: 0, value: 0 }],
  } } } });
  player.setPattern({ id: 'p1', length: 1, channels: [{ instrumentId: 1, rows: [{ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }] }] } as unknown as Pattern);
  player.processPatternRow(0);
  expect(h.pan).toHaveBeenLastCalledWith(0, -1);
  expect(h.songPan).not.toHaveBeenCalled();
  player.releaseLanes();
  expect(h.pan).toHaveBeenLastCalledWith(0, 0.5);
});

it('a MIDI pan knob moves the mixer pan of the channel under the cursor', async () => {
  useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 2 } }));
  routeParameterToEngine('mixer.pan', 1);
  await vi.waitFor(() => expect(useMixerStore.getState().channels[2].pan).toBe(1));
});
