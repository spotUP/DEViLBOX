import { describe, expect, it } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';
import { anythingSoloed, computeAlignment, isGroupSilenced, slotRoutes, withGroupMutes } from '../mixerRouting';

const fx = (type: string, extra: Partial<EffectConfig> = {}): EffectConfig =>
  ({ id: type, category: 'tonejs', type, enabled: true, wet: 100, parameters: {}, ...extra }) as EffectConfig;
const limiter = fx('Limiter', { parameters: { lookahead: 10 } });
const strip = (over: Partial<{ muted: boolean; soloed: boolean; outputGroup: number | null; insertEffects: EffectConfig[]; sendLevels: number[] }> = {}) =>
  ({ muted: false, soloed: false, outputGroup: null, insertEffects: [], sendLevels: [0, 0, 0, 0, 0, 0], ...over });
const group = (over: object = {}) => ({ id: 1, muted: false, soloed: false, insertEffects: [] as EffectConfig[], ...over });

describe('mute and solo across groups', () => {
  it('a muted group mutes its channels and no other', () => {
    expect(withGroupMutes([strip({ outputGroup: 1 }), strip()], [group({ muted: true })]).map((c) => c.muted)).toEqual([true, false]);
  });

  it('a soloed channel keeps its own group open and closes the others', () => {
    const channels = [strip({ outputGroup: 1, soloed: true }), strip({ outputGroup: 2 })];
    const groups = [group(), group({ id: 2 })];
    const solo = anythingSoloed(channels, groups);
    expect(groups.map((g) => isGroupSilenced(g, channels, solo))).toEqual([false, true]);
  });

  it('hands back the same channels when there are no groups', () => {
    const channels = [strip()];
    expect(withGroupMutes(channels, [])).toBe(channels);
  });
});

describe('delay compensation', () => {
  it('holds every path back to the slowest one', () => {
    const a = computeAlignment({
      channels: [strip({ insertEffects: [limiter] }), strip(), strip({ outputGroup: 1 })],
      groups: [group({ insertEffects: [limiter] })], sendBuses: [{ effects: [] }], delayCompensation: true,
    }, 48000);
    expect(a.channels.map((s) => Math.round(s * 1000))).toEqual([0, 10, 10]);
    expect([a.mix, a.direct, a.groups.get(1)!].map((s) => Math.round(s * 1000))).toEqual([20, 10, 0]);
  });

  it('asks for nothing when it is off', () => {
    const m = { channels: [strip({ insertEffects: [limiter] })], groups: [], sendBuses: [], delayCompensation: false };
    expect(computeAlignment(m, 48000)).toMatchObject({ channels: [0], mix: 0, direct: 0 });
    expect(slotRoutes(m, 48000).size).toBe(0);
  });
});
