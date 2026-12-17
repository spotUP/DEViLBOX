/**
 * "pulling knobs to tweak the 909 i added does nothing": the TR909 panel writes config.tr909.<drum>.<param>, but the
 * instrument read only config.drumMachine at creation and its applyConfig was a no-op, so no knob reached a trigger.
 */
import { describe, it, expect, vi } from 'vitest';

const triggers: Array<{ drum: string; params: Record<string, number> }> = [];
vi.mock('tone', () => {
  class Node { connect() { return this; } disconnect() { return this; } dispose() { return this; } }
  class Gain extends Node { input = {}; }
  class Volume extends Node { volume = { value: 0 }; }
  return { Gain, Volume, getContext: () => ({ rawContext: {} }), now: () => 0 };
});
vi.mock('../TR909Synth', () => ({
  TR909Synth: class { trigger(drum: string, _t: number, params: Record<string, number>) { triggers.push({ drum, params }); } },
}));

import { createTR909Instrument } from '../createTR909Instrument';
import type { InstrumentConfig } from '../../../types/instrument';

type Inst = { triggerAttack(n: string, t?: number, v?: number): void; applyConfig(c: unknown): void };

describe('TR909 panel knobs', () => {
  it('a knob value in config.tr909 reaches the trigger, and a live change is heard on the next hit', () => {
    const cfg = { id: 1, name: '909', synthType: 'TR909', volume: 0, tr909: { kick: { decay: 80 } } } as unknown as InstrumentConfig;
    const inst = createTR909Instrument(cfg) as unknown as Inst;
    inst.triggerAttack('C1', 0, 1);
    const first = triggers.at(-1)!;
    expect(first.drum).toBe('kick');
    expect(first.params.decay).toBe(80);

    inst.applyConfig({ kick: { decay: 10, tune: 70, level: 50 } });
    inst.triggerAttack('C1', 0, 1);
    const second = triggers.at(-1)!;
    expect(second.params).toMatchObject({ decay: 10, tune: 70, level: 50 });
  });
});
