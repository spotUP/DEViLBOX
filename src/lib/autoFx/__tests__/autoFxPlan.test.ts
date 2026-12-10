import { describe, it, expect } from 'vitest';
import { planAutoFx, autoFxFamilyOf, MAX_CHANNEL_INSERTS } from '../autoFxPlan';
import type { ChannelRole } from '@/bridge/analysis/MusicAnalysis';

const ALL_ROLES: ChannelRole[] = ['bass', 'lead', 'chord', 'percussion', 'arpeggio', 'pad', 'empty', 'skank', 'fx'];
const types = (fx: { type: string }[]) => fx.map((e) => e.type);

describe('autoFxFamilyOf', () => {
  it('reads the family from registry family, song format and editor mode', () => {
    expect(autoFxFamilyOf({ registryFamily: 'amiga-native' })).toBe('amiga');
    expect(autoFxFamilyOf({ registryFamily: 'uade-only' })).toBe('amiga');
    expect(autoFxFamilyOf({ registryFamily: 'libopenmpt', songFormat: 'MOD' })).toBe('amiga');
    expect(autoFxFamilyOf({ editorMode: 'hively' })).toBe('amiga');
    expect(autoFxFamilyOf({ registryFamily: 'c64-chip' })).toBe('chip');
    expect(autoFxFamilyOf({ editorMode: 'furnace', registryFamily: 'pc-tracker' })).toBe('chip');
    expect(autoFxFamilyOf({ registryFamily: 'pc-tracker', songFormat: 'XM', editorMode: 'classic' })).toBe('pc');
    expect(autoFxFamilyOf({ registryFamily: 'midi' })).toBe('other');
    expect(autoFxFamilyOf({})).toBe('other');
  });
});

describe('planAutoFx master chain', () => {
  it('Amiga: Paula chain with a quiet room before the ceiling', () => {
    const plan = planAutoFx({ family: 'amiga', bpm: 125, roles: [] });
    const t = types(plan.master);
    expect(t).toContain('EQ8Band');
    expect(t.indexOf('MVerb')).toBe(t.indexOf('Maximizer') - 1);
    expect(plan.master.find((e) => e.type === 'MVerb')?.wet).toBeLessThanOrEqual(10);
    expect(plan.gainCompensationDb).toBeLessThan(0);
  });

  it('chip: bass weight, sparkle, space, then a ceiling', () => {
    const t = types(planAutoFx({ family: 'chip', bpm: 150, roles: [] }).master);
    expect(t).toEqual(expect.arrayContaining(['BassEnhancer', 'Exciter', 'Compressor', 'MVerb']));
  });

  it('PC tracker: multiband glue', () => {
    expect(types(planAutoFx({ family: 'pc', bpm: 140, roles: [] }).master)).toEqual(expect.arrayContaining(['EQ8Band', 'GOTTComp']));
  });

  it('every family ends in exactly one ceiling at or below -0.8 dB', () => {
    for (const family of ['amiga', 'chip', 'pc', 'other'] as const) {
      const { master } = planAutoFx({ family, bpm: 120, roles: [] });
      const last = master[master.length - 1];
      expect(last.type, family).toBe('Maximizer');
      expect(Number(last.parameters.ceiling), family).toBeLessThanOrEqual(-0.8);
      expect(master.filter((e) => e.type === 'Maximizer').length, family).toBe(1);
      expect(master.every((e) => e.enabled && e.wet >= 0 && e.wet <= 100), family).toBe(true);
    }
  });
});

describe('planAutoFx channel inserts', () => {
  const plan = planAutoFx({ family: 'pc', bpm: 120, roles: ALL_ROLES });

  it('maps each role to its chain and leaves unknown roles dry', () => {
    expect(plan.channels).toHaveLength(ALL_ROLES.length);
    expect(types(plan.channels[0])).toEqual(['TapeSaturation', 'Compressor']); // bass
    expect(types(plan.channels[1])).toEqual(['PingPongDelay']);                // lead
    expect(types(plan.channels[2])).toEqual(['Chorus']);                       // chord
    expect(types(plan.channels[3])).toEqual(['Compressor', 'EQ3']);            // percussion
    expect(types(plan.channels[4])).toEqual(['PingPongDelay']);                // arpeggio
    expect(types(plan.channels[5])).toEqual(['Chorus']);                       // pad
    expect(plan.channels[6]).toEqual([]);                                      // empty
    expect(plan.channels[7]).toEqual([]);                                      // skank
    expect(plan.channels[8]).toEqual([]);                                      // fx
  });

  it('never exceeds the insert limit and keeps space effects quiet', () => {
    for (const chain of plan.channels) {
      expect(chain.length).toBeLessThanOrEqual(MAX_CHANNEL_INSERTS);
      for (const e of chain) if (e.type === 'PingPongDelay' || e.type === 'Chorus') expect(e.wet).toBeLessThanOrEqual(20);
    }
  });

  it('sets delay time from the tempo', () => {
    // 120 BPM: dotted eighth = 0.375 s, sixteenth = 0.125 s
    expect(plan.channels[1][0].parameters).toMatchObject({ time: 0.375, bpmSync: 1, syncDivision: '1/8d' });
    expect(plan.channels[4][0].parameters).toMatchObject({ time: 0.125, syncDivision: '1/16' });
    const fast = planAutoFx({ family: 'pc', bpm: 150, roles: ['lead'] });
    expect(fast.channels[0][0].parameters.time).toBeCloseTo(0.3, 4);
  });

  it('falls back to 125 BPM on a bad tempo', () => {
    const p = planAutoFx({ family: 'amiga', bpm: 0, roles: ['arpeggio'] });
    expect(p.channels[0][0].parameters.time).toBeCloseTo(0.12, 4);
  });

  it('returns fresh objects: editing a plan does not change the preset library', () => {
    const a = planAutoFx({ family: 'chip', bpm: 120, roles: ['bass'] });
    a.master[0].parameters.frequency = 1;
    a.channels[0][1].parameters.threshold = 0;
    const b = planAutoFx({ family: 'chip', bpm: 120, roles: ['bass'] });
    expect(b.master[0].parameters.frequency).not.toBe(1);
    expect(b.channels[0][1].parameters.threshold).not.toBe(0);
  });
});
