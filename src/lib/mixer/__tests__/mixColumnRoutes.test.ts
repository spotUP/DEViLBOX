/** A channel with pan or send columns gets a native engine slot of its own; without them the plan is as before. */
import { describe, expect, it } from 'vitest';
import { slotRoutes } from '../mixerRouting';
import { planIsolationSlots } from '@/engine/tone/ChannelRoutedEffects';

const strip = { insertEffects: [], outputGroup: null, sendLevels: [0, 0, 0, 0, 0, 0] };
const mixer = { channels: [strip, strip, strip], groups: [], sendBuses: [], delayCompensation: false } as never;

describe('slot routes of mix columns', () => {
  it('pan asks for a panner, a send for a tap, and nothing else changes', () => {
    expect(slotRoutes(mixer, 48000).size).toBe(0);
    const routes = slotRoutes(mixer, 48000, new Map([[0, { mixPan: true as const }], [2, { sendB: true as const }]]));
    expect([...routes]).toEqual([
      [0, { group: null, sends: false, preDelay: 0, postDelay: 0, pan: true }],
      [2, { group: null, sends: true, preDelay: 0, postDelay: 0 }],
    ]);
    const slots = planIsolationSlots(new Map(), new Map(), routes);
    expect(slots.map((s) => s.channels)).toEqual([[0], [2]]);
  });
});
