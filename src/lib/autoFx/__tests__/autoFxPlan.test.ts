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

const SPACE = new Set(['MVerb', 'Reverb', 'PingPongDelay', 'FeedbackDelay', 'Chorus', 'ShimmerReverb', 'SpringReverb']);
const FAMILIES = ['amiga', 'chip', 'pc', 'other'] as const;

describe('planAutoFx master chain', () => {
  it('is glue only: EQ then one ceiling, no reverb, delay or chorus on the whole mix', () => {
    for (const family of FAMILIES) {
      const { master } = planAutoFx({ family, bpm: 120, roles: ['bass', 'lead', 'percussion'] });
      expect(master.every((e) => ['EQ8Band', 'EQ3', 'Maximizer', 'Limiter'].includes(e.type)), family).toBe(true);
      expect(master.some((e) => SPACE.has(e.type)), family).toBe(false);
      expect(master.length, family).toBeLessThanOrEqual(2);
    }
  });

  it('keeps the family EQ: Amiga and PC the measured EQ8Band, chip a gentle EQ3', () => {
    expect(types(planAutoFx({ family: 'amiga', bpm: 125, roles: [] }).master)).toEqual(['EQ8Band', 'Maximizer']);
    expect(types(planAutoFx({ family: 'pc', bpm: 125, roles: [] }).master)).toEqual(['EQ8Band', 'Maximizer']);
    expect(types(planAutoFx({ family: 'chip', bpm: 125, roles: [] }).master)).toEqual(['EQ3', 'Maximizer']);
    // The Amiga EQ tames the top, the PC one adds air: they differ.
    const amiga = planAutoFx({ family: 'amiga', bpm: 125, roles: [] }).master[0].parameters;
    const pc = planAutoFx({ family: 'pc', bpm: 125, roles: [] }).master[0].parameters;
    expect(amiga.highShelfGain).not.toBe(pc.highShelfGain);
  });

  it('every family ends in exactly one ceiling at or below -0.8 dB', () => {
    for (const family of FAMILIES) {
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

  it('maps each role to its own chain and leaves unknown roles dry', () => {
    expect(plan.channels).toHaveLength(ALL_ROLES.length);
    expect(types(plan.channels[0])).toEqual(['TapeSaturation', 'Compressor']);   // bass
    expect(types(plan.channels[1])).toEqual(['PingPongDelay', 'MVerb']);         // lead
    expect(types(plan.channels[2])).toEqual(['Chorus', 'MVerb']);                // chord
    expect(types(plan.channels[3])).toEqual(['Compressor', 'EQ3', 'MVerb']);     // percussion
    expect(types(plan.channels[4])).toEqual(['PingPongDelay', 'MVerb']);         // arpeggio
    expect(types(plan.channels[5])).toEqual(['Chorus', 'MVerb']);                // pad
    expect(plan.channels[6]).toEqual([]);                                        // empty
    expect(plan.channels[7]).toEqual([]);                                        // skank
    expect(plan.channels[8]).toEqual([]);                                        // fx
  });

  it('different roles get different chains', () => {
    const [bass, lead, chord, drums] = plan.channels.map((c) => JSON.stringify(types(c)));
    expect(new Set([bass, lead, chord, drums]).size).toBe(4);
  });

  it('bass gets compression and no space; drums compression and at most a short room', () => {
    const bass = plan.channels[0];
    expect(bass.some((e) => e.type === 'Compressor')).toBe(true);
    expect(bass.some((e) => SPACE.has(e.type))).toBe(false);
    const drums = plan.channels[3];
    expect(drums.some((e) => e.type === 'Compressor')).toBe(true);
    expect(drums.some((e) => e.type === 'PingPongDelay' || e.type === 'Chorus')).toBe(false);
    const drumRoom = drums.find((e) => e.type === 'MVerb');
    const leadRoom = plan.channels[1].find((e) => e.type === 'MVerb');
    expect(Number(drumRoom?.parameters.size)).toBeLessThan(Number(leadRoom?.parameters.size));
  });

  it('a kick or hi-hat channel stays tight: no room', () => {
    const p = planAutoFx({ family: 'amiga', bpm: 125, roles: ['percussion', 'percussion', 'percussion'], subroles: ['kick', 'hat', 'snare'] });
    expect(types(p.channels[0])).toEqual(['Compressor', 'EQ3']);
    expect(types(p.channels[1])).toEqual(['Compressor', 'EQ3']);
    expect(types(p.channels[2])).toContain('MVerb');
  });

  it('never exceeds the insert limit and keeps space effects quiet', () => {
    for (const chain of plan.channels) {
      expect(chain.length).toBeLessThanOrEqual(MAX_CHANNEL_INSERTS);
      for (const e of chain) if (SPACE.has(e.type)) expect(e.wet).toBeLessThanOrEqual(20);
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
    const a = planAutoFx({ family: 'amiga', bpm: 120, roles: ['bass', 'lead'] });
    a.master[0].parameters.hpFreq = 1;
    a.channels[0][1].parameters.threshold = 0;
    a.channels[1][1].parameters.damping = 0;
    const b = planAutoFx({ family: 'amiga', bpm: 120, roles: ['bass', 'lead'] });
    expect(b.master[0].parameters.hpFreq).not.toBe(1);
    expect(b.channels[0][1].parameters.threshold).not.toBe(0);
    expect(b.channels[1][1].parameters.damping).not.toBe(0);
  });
});
