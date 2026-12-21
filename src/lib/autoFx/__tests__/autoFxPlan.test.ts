import { describe, it, expect } from 'vitest';
import { planAutoFx, autoFxFamilyOf, MAX_CHANNEL_INSERTS } from '../autoFxPlan';
import { AMIGA_ENHANCER_DEFAULT_AMOUNT } from '@engine/effects/AmigaSoundEnhancerEffect';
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
    // No registered file name: the song format decides (new songs, UADE songs).
    for (const songFormat of ['MED', 'SMON', 'FC', 'JamCracker', 'UADE', 'OKT']) expect(autoFxFamilyOf({ songFormat }), songFormat).toBe('amiga');
    // MTM, DSM and other PC importers tag their songs MOD.
    expect(autoFxFamilyOf({ registryFamily: 'pc-tracker', songFormat: 'MOD' })).toBe('pc');
  });
});

const SPACE = new Set(['MVerb', 'Reverb', 'PingPongDelay', 'FeedbackDelay', 'Chorus', 'ShimmerReverb', 'SpringReverb']);
const FAMILIES = ['amiga', 'chip', 'pc', 'other'] as const;

describe('planAutoFx master chain', () => {
  it('is glue only: EQ then one ceiling, no reverb, delay or chorus on the whole mix', () => {
    for (const family of FAMILIES) {
      const { master } = planAutoFx({ family, bpm: 120, roles: ['bass', 'lead', 'percussion'] });
      expect(master.every((e) => ['GEQ31', 'AmigaSoundEnhancer', 'EQ8Band', 'EQ3', 'Exciter', 'Compressor', 'Clipper', 'Maximizer', 'Limiter'].includes(e.type)), family).toBe(true);
      expect(master.some((e) => SPACE.has(e.type)), family).toBe(false);
      expect(master.length, family).toBe(family === 'amiga' ? 7 : 6);
    }
  });

  it('keeps the family EQ: Amiga the 31-band restoration curve, PC the measured EQ8Band, chip a gentle EQ3', () => {
    expect(types(planAutoFx({ family: 'amiga', bpm: 125, roles: [] }).master)).toEqual(['GEQ31', 'AmigaSoundEnhancer', 'EQ8Band', 'Exciter', 'Compressor', 'Clipper', 'Maximizer']);
    expect(types(planAutoFx({ family: 'pc', bpm: 125, roles: [] }).master)).toEqual(['EQ8Band', 'EQ8Band', 'Exciter', 'Compressor', 'Clipper', 'Maximizer']);
    expect(types(planAutoFx({ family: 'chip', bpm: 125, roles: [] }).master)).toEqual(['EQ3', 'EQ8Band', 'Exciter', 'Compressor', 'Clipper', 'Maximizer']);
    // The Amiga curve: no lift under 40 Hz, body at 63-100 Hz, the top softened, the midrange flat.
    const amiga = planAutoFx({ family: 'amiga', bpm: 125, roles: [] }).master[0].parameters;
    expect(amiga).toMatchObject({ band_0: -6, band_3: -1, band_6: 2, band_17: 0, band_26: -2, band_30: -4 });
  });

  it('the Amiga chain alone holds the Amiga Sound Enhancer, at its default amount', () => {
    for (const family of FAMILIES) {
      const found = planAutoFx({ family, bpm: 125, roles: [] }).master.filter((e) => e.type === 'AmigaSoundEnhancer');
      expect(found.map((e) => e.parameters.amount), family).toEqual(family === 'amiga' ? [AMIGA_ENHANCER_DEFAULT_AMOUNT] : []);
    }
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
    expect(types(plan.channels[0])).toEqual(['EQ8Band', 'TapeSaturation', 'Compressor']); // bass
    expect(types(plan.channels[1])).toEqual(['EQ8Band', 'PingPongDelay']);       // lead
    expect(types(plan.channels[2])).toEqual(['EQ8Band', 'Chorus']);              // chord
    expect(types(plan.channels[3])).toEqual(['Compressor', 'EQ8Band']);          // percussion
    expect(types(plan.channels[4])).toEqual(['EQ8Band', 'PingPongDelay']);       // arpeggio
    expect(types(plan.channels[5])).toEqual(['EQ8Band', 'Chorus']);              // pad
    expect(plan.channels[6]).toEqual([]);                                        // empty
    expect(plan.channels[7]).toEqual([]);                                        // skank
    expect(plan.channels[8]).toEqual([]);                                        // fx
  });

  it('different roles get different chains', () => {
    const [bass, lead, chord, drums] = plan.channels.map((c) => JSON.stringify(types(c)));
    expect(new Set([bass, lead, chord, drums]).size).toBe(4);
  });

  describe('role EQ', () => {
    const eqOf = (family: 'amiga' | 'pc', role: ChannelRole, subrole?: 'kick' | 'hat' | 'snare') =>
      planAutoFx({ family, bpm: 125, roles: [role], subroles: [subrole] }).channels[0].find((e) => e.type === 'EQ8Band')!.parameters as Record<string, number>;

    it('every sounding role has one EQ; it comes before the saturator, echo, chorus and room', () => {
      const p = planAutoFx({ family: 'amiga', bpm: 125, roles: ALL_ROLES });
      for (const [i, role] of ALL_ROLES.entries()) {
        const chain = types(p.channels[i]);
        if (chain.length === 0) continue;
        expect(chain.filter((t) => t === 'EQ8Band'), role).toHaveLength(1);
        for (const later of ['TapeSaturation', 'PingPongDelay', 'Chorus', 'MVerb']) {
          if (chain.includes(later)) expect(chain.indexOf('EQ8Band'), `${role} before ${later}`).toBeLessThan(chain.indexOf(later));
        }
      }
    });

    it('bass: weight at 90 Hz, mud cut, and on Paula the images above the bass are removed', () => {
      const bass = eqOf('amiga', 'bass');
      expect(bass).toMatchObject({ hpFreq: 30, lowShelfFreq: 80, lowShelfGain: 5, peak1Freq: 260, peak1Gain: -3.5, peak2Gain: 2, peak4Freq: 6300, peak4Gain: -3, lpFreq: 9000 });
    });

    it('kick thumps and clicks; a hi-hat loses its lows and gets no air boost', () => {
      expect(eqOf('amiga', 'percussion', 'kick')).toMatchObject({ lowShelfFreq: 65, lowShelfGain: 4.5, peak1Gain: -4, peak3Freq: 3000, peak3Gain: 3 });
      const hat = eqOf('amiga', 'percussion', 'hat');
      expect(hat).toMatchObject({ hpFreq: 300, lowShelfGain: 0, lpFreq: 20000 });
      expect(hat.peak4Gain).toBeLessThan(0);
      expect(hat.highShelfGain).toBeLessThanOrEqual(0);
      expect(eqOf('amiga', 'percussion', 'snare')).toMatchObject({ peak3Freq: 2500, peak3Gain: 3.5 });
    });

    it('the lead has presence the arpeggio does not; a pad dips where the lead sits and has the firmest top cut', () => {
      const lead = eqOf('amiga', 'lead'), arp = eqOf('amiga', 'arpeggio'), pad = eqOf('amiga', 'pad');
      expect(lead).toMatchObject({ hpFreq: 100, peak3Freq: 2000, peak3Gain: 3.5, peak4Gain: -2.5 });
      expect(arp.peak3Gain).toBe(0);
      expect(pad.peak3Gain).toBeLessThan(0);
      expect(pad.lpFreq).toBeLessThan(lead.lpFreq);
      expect(pad.peak4Gain).toBeLessThan(lead.peak4Gain);
    });

    it('no role lifts below 60 Hz or above 4 kHz (rumble and aliasing are never boosted)', () => {
      for (const family of ['amiga', 'pc'] as const) {
        for (const [role, sub] of [['bass'], ['lead'], ['arpeggio'], ['pad'], ['chord'], ['percussion', 'kick'], ['percussion', 'hat'], ['percussion', 'snare']] as const) {
          const e = eqOf(family, role, sub);
          expect(e.lowShelfFreq, role).toBeGreaterThanOrEqual(60);
          expect(e.highShelfGain, role).toBeLessThanOrEqual(0);
          for (const n of [1, 2, 3, 4]) if (e[`peak${n}Gain`] > 0) expect(e[`peak${n}Freq`], role).toBeLessThanOrEqual(4000);
        }
      }
    });

    it('only Paula gets the low-pass and the full image cut; other families keep their top', () => {
      const amiga = eqOf('amiga', 'pad'), pc = eqOf('pc', 'pad');
      expect(pc.lpFreq).toBe(20000);
      expect(pc.peak4Gain).toBe(amiga.peak4Gain / 2);
      expect(pc.highShelfGain).toBe(amiga.highShelfGain / 2);
      expect(pc.peak1Gain).toBe(amiga.peak1Gain); // the body shaping is the same
    });
  });

  it('bass gets compression and no space; drums compression and no room', () => {
    const bass = plan.channels[0];
    expect(bass.some((e) => e.type === 'Compressor')).toBe(true);
    expect(bass.some((e) => SPACE.has(e.type))).toBe(false);
    const drums = plan.channels[3];
    expect(drums.some((e) => e.type === 'Compressor')).toBe(true);
    expect(drums.some((e) => e.type === 'PingPongDelay' || e.type === 'Chorus')).toBe(false);
    expect(drums.some((e) => SPACE.has(e.type))).toBe(false);
  });

  it('Auto never adds reverb on any role or family', () => {
    const REVERB = new Set(['MVerb', 'Reverb', 'ShimmerReverb', 'SpringReverb']);
    for (const family of ['amiga', 'pc', 'chip', 'other'] as const) {
      const p = planAutoFx({ family, bpm: 125, roles: ALL_ROLES });
      for (const fx of [...p.channels.flat(), ...p.master]) expect(REVERB.has(fx.type)).toBe(false);
    }
  });

  it('Auto never adds reverb, on any drum subrole', () => {
    const p = planAutoFx({ family: 'amiga', bpm: 125, roles: ['percussion', 'percussion', 'percussion'], subroles: ['kick', 'hat', 'snare'] });
    expect(types(p.channels[0])).toEqual(['Compressor', 'EQ8Band']);
    expect(types(p.channels[1])).toEqual(['Compressor', 'EQ8Band']);
    expect(types(p.channels[2])).toEqual(['Compressor', 'EQ8Band']);
  });

  it('never exceeds the insert limit and keeps space effects quiet', () => {
    for (const chain of plan.channels) {
      expect(chain.length).toBeLessThanOrEqual(MAX_CHANNEL_INSERTS);
      for (const e of chain) if (SPACE.has(e.type)) expect(e.wet).toBeLessThanOrEqual(20);
    }
  });

  it('sets delay time from the tempo', () => {
    // 120 BPM: dotted eighth = 0.375 s, sixteenth = 0.125 s
    expect(plan.channels[1][1].parameters).toMatchObject({ time: 0.375, bpmSync: 1, syncDivision: '1/8d' });
    expect(plan.channels[4][1].parameters).toMatchObject({ time: 0.125, syncDivision: '1/16' });
    const fast = planAutoFx({ family: 'pc', bpm: 150, roles: ['lead'] });
    expect(fast.channels[0][1].parameters.time).toBeCloseTo(0.3, 4);
  });

  it('falls back to 125 BPM on a bad tempo', () => {
    const p = planAutoFx({ family: 'amiga', bpm: 0, roles: ['arpeggio'] });
    expect(p.channels[0][1].parameters.time).toBeCloseTo(0.12, 4);
  });

  it('returns fresh objects: editing a plan does not change the preset library', () => {
    const a = planAutoFx({ family: 'amiga', bpm: 120, roles: ['bass', 'lead'] });
    a.master[0].parameters.band_0 = 1;
    a.channels[0][0].parameters.hpFreq = 1;
    a.channels[0][2].parameters.threshold = 0;
    a.channels[1][1].parameters.feedback = 0;
    const b = planAutoFx({ family: 'amiga', bpm: 120, roles: ['bass', 'lead'] });
    expect(b.master[0].parameters.band_0).not.toBe(1);
    expect(b.channels[0][0].parameters.hpFreq).not.toBe(1);
    expect(b.channels[0][2].parameters.threshold).not.toBe(0);
    expect(b.channels[1][1].parameters.feedback).not.toBe(0);
  });

  it('polished + louder: bass lift on the master and the bass role, air, glue and drive before the ceiling', () => {
    for (const family of ['amiga', 'chip', 'pc', 'other'] as const) {
      const master = planAutoFx({ family, bpm: 125, roles: ['bass'] }).master;
      const lift = master.find((e, i) => i > 0 && e.type === 'EQ8Band')!.parameters;
      expect(lift.lowShelfFreq, family).toBe(80);
      expect(Number(lift.lowShelfGain), family).toBeGreaterThanOrEqual(2);
      const order = master.map((e) => e.type);
      expect(order.indexOf('Compressor'), family).toBeLessThan(order.indexOf('Clipper'));
      expect(order.indexOf('Clipper'), family).toBe(order.length - 2);
      expect(Number(master.find((e) => e.type === 'Clipper')!.parameters.ceiling), family).toBeGreaterThan(-1);
    }
    const bass = planAutoFx({ family: 'pc', bpm: 125, roles: ['bass'] }).channels[0][0].parameters;
    expect(Number(bass.lowShelfGain)).toBeGreaterThanOrEqual(4);
    expect(Number(bass.lowShelfFreq)).toBeLessThanOrEqual(120);
    expect(Number(bass.peak1Gain)).toBeLessThanOrEqual(-3);
  });
});
