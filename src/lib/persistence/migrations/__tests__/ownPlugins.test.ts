/**
 * Songs that name plugins from another server must keep playing on our own parts: same slot, same mix lane, the
 * plugin's settings under their new names, one notice for the whole song.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';
import { useNotificationStore } from '@stores/useNotificationStore';
import { withUniqueEffectIds } from '@stores/instrument/effectsChainOps';
import { migrateStoredInstrument, CURRENT_SCHEMA } from '../index';
import { SynthRegistry } from '@/engine/registry/SynthRegistry';
import { packageValues } from '@/engine/registry/packageValues';
import { instrumentOffsetDb } from '@/engine/factories/volumeNormalization';
import { ownEffect, ownInstrument } from '../ownPlugins';

const fx = (type: string, parameters: Record<string, unknown> = {}, more: Partial<EffectConfig> = {}): EffectConfig =>
  ({ id: 'slot-7', category: 'wam', type, enabled: true, wet: 100, parameters, ...more }) as unknown as EffectConfig;

beforeEach(() => { vi.useFakeTimers(); useNotificationStore.setState({ notifications: [] }); });
afterEach(() => { vi.runAllTimers(); vi.useRealTimers(); });

describe('effects that were plugins on another server', () => {
  it('Graphic Equalizer: every band by name, untouched bands at the plugin\'s own start', () => {
    const eq = ownEffect(fx('WAMGraphicEQ', { peaking_3_gain: 6, peaking_3_Q: 2, lowshelf_1_gain: -4, highpass_0_frequency: 60 }, { wet: 80 }))!;
    expect(eq).toMatchObject({ id: 'slot-7', type: 'EQ8Band', category: 'wasm', wet: 80, enabled: true });
    expect(eq.parameters).toMatchObject({
      hpFreq: 60, lpFreq: 18000, lowShelfFreq: 80, lowShelfGain: -4, highShelfFreq: 10000, highShelfGain: 0,
      peak1Freq: 230, peak1Gain: 0, peak2Freq: 2500, peak2Gain: 6, peak2Q: 2, peak3Freq: 5000, peak4Gain: 0,
    });
  });

  it('Graphic Equalizer: peaks moved high go to the bands that reach them', () => {
    const p = ownEffect(fx('WAMGraphicEQ', { peaking_2_frequency: 4000, peaking_2_gain: 1, peaking_3_frequency: 9000, peaking_3_gain: 2, peaking_4_frequency: 15000, peaking_4_gain: 3 }))!.parameters;
    expect([p.peak1Gain, p.peak2Freq, p.peak2Gain, p.peak3Freq, p.peak3Gain, p.peak4Freq, p.peak4Gain]).toEqual([0, 4000, 1, 9000, 2, 15000, 3]);
  });

  it('both ping pong delays keep their time and the loss per round', () => {
    for (const [type, prefix] of [['WAMPingPongDelay', ''], ['WAMFaustDelay', '/PingPongDelayFaust/']]) {
      const delay = ownEffect(fx(type, { [`${prefix}time`]: 0.3, [`${prefix}feedback`]: 0.49, bpmSync: 1 }, { wet: 40 }))!;
      expect(delay).toMatchObject({ type: 'PingPongDelay', category: 'tonejs' });
      expect(delay.parameters).toMatchObject({ time: 0.3, bpmSync: 1 });
      expect(delay.parameters.feedback).toBeCloseTo(0.7, 6);
      expect(delay.wet).toBeGreaterThan(1);
      expect(delay.wet).toBeLessThan(40); // the plugin let the dry signal through inside its own mix
    }
    expect(ownEffect(fx('WAMPingPongDelay', { feedback: 0 }))!.wet).toBe(0); // no feedback, no echo at all
  });

  it.each([
    ['WAMBigMuff', { '/BigMuff/Drive': 40, '/BigMuff/Tone': 0.8, Sustain: 0.4, Volume: 0.7 }, 'BigMuff', { input: 0, drive: 40, tone: 80, output: 100 }],
    ['WAMTS9', { '/TS9_OverdriveFaustGenerated/TubeScreamer/tone': 700 }, 'TS9Overdrive', { drive: 50, tone: 700, level: -16 }],
    ['WAMStonePhaser', { '/StonePhaserStereo/Color': 1, '/StonePhaserStereo/Lo-cut': 90, '/StonePhaserStereo/Stereo_phase': -45 }, 'StonePhaser', { color: 1, rate: 0.2, feedback: 75, lowCut: 90, blend: 50, stereoPhase: -45 }],
    ['WAMQuadraFuzz', { midHighGain: 0.9 }, 'QuadraFuzz', { low: 60, lowMid: 80, highMid: 90, high: 50 }],
    ['WAMPitchShifter', { pitch_shift: -5, formant_shift: 7 }, 'PitchFormant', { pitch: -5, formant: 7, formantBase: 100, keepFormants: 0 }],
  ])('%s: the knobs keep their places on our own pedal', (type, stored, own, settings) => {
    const pedal = ownEffect(fx(type, stored, { wet: 55 }))!;
    expect(pedal).toMatchObject({ id: 'slot-7', type: own, category: 'wasm', wet: 55, enabled: true });
    expect(pedal.parameters).toEqual(settings);
  });

  it('a plugin switched off on its own panel stays off', () => {
    expect(ownEffect(fx('WAMFaustDelay', { '/PingPongDelayFaust/bypass': 1 }))!.enabled).toBe(false);
    expect(ownEffect(fx('WAMGraphicEQ', { enabled: 0 }))!.enabled).toBe(false);
  });

  it('Pedalboard leaves the chain, the others keep their order', () => {
    const chain = withUniqueEffectIds([fx('EQ3', {}, { id: 'a' }), fx('WAMPedalboard', {}, { id: 'b' }), fx('Reverb', {}, { id: 'c' })]);
    expect(chain.map((e) => e.id)).toEqual(['a', 'c']);
  });

  it('leaves every other effect as the same object', () => {
    const reverb = fx('Reverb', { decay: 2 });
    expect(ownEffect(reverb)).toBe(reverb);
  });
});

describe('instruments that were plugins on another server', () => {
  const inst = (more: object): InstrumentConfig => ({ id: 3, name: 'Pad', type: 'synth', volume: -12, pan: 10, effects: [], ...more }) as unknown as InstrumentConfig;

  it.each([
    ['by its own type', { synthType: 'WAMOBXd' }],
    ['by its address', { synthType: 'WAM', wam: { moduleUrl: 'https://mainline.i3s.unice.fr/wam2/packages/obxd/index.js', pluginState: null } }],
    ['by the address written another way', { synthType: 'WAM', wam: { moduleUrl: 'http://MAINLINE.i3s.unice.fr.:80/x/../wam2/packages/obxd/index.js?a#b', pluginState: null } }],
  ])('OB-Xd %s plays on OB-Xf at the same loudness', (_how, config) => {
    const now = migrateStoredInstrument(inst(config), CURRENT_SCHEMA);
    expect(now).toMatchObject({ id: 3, name: 'Pad', pan: 10, synthType: 'OBXf', parameters: { FilterCutoff: 0.55, Osc1Pitch: 0 } });
    expect(now.volume).toBeCloseTo(-26.6);
    expect(now.wam).toBeUndefined();
  });

  const FOREIGN = 'https://mainline.i3s.unice.fr/wam2/packages';
  it.each([
    ['Synth-101', 'WAMSynth101', `${FOREIGN}/synth101/dist/index.js`, 'LemusSH101'],
    ['TinySynth', 'WAMTinySynth', `${FOREIGN}/tinySynth/src/index.js`, 'TinySynth'],
    ['Faust Flute', 'WAMFaustFlute', `${FOREIGN}/faustFlute/index.js`, 'FaustFlute'],
  ])('%s plays on our own part, by its type and by its address, and no longer names the server', (_name, synthType, moduleUrl, own) => {
    for (const stored of [{ synthType, volume: -20 }, { synthType: 'WAM', volume: -20, wam: { moduleUrl, pluginState: null } }]) {
      const now = ownInstrument(inst(stored));
      expect(now).toMatchObject({ id: 3, name: 'Pad', pan: 10, synthType: own });
      expect(now.wam).toBeUndefined();
      // The plugins had no level entry of their own. The SH-101 is 0.7 dB softer than the plugin at this setting (synth101StartSound.test.ts).
      expect(now.volume! + instrumentOffsetDb(own)).toBeCloseTo(-20 + (own === 'LemusSH101' ? 0.7 : 0), 5);
    }
  });

  it('TinySynth starts at program 1, Acoustic Grand Piano, the only one the plugin played', () => {
    const { params } = ownInstrument(inst({ synthType: 'WAMTinySynth' })).tinySynth!;
    const table = SynthRegistry.packageOf('TinySynth')!.params;
    expect(table[0].choices![packageValues(table, params)[0]]).toBe('1 Acoustic Grand Piano');
  });

  it('the flute is in tune, where its model was not, and keeps the knobs a song did store', () => {
    const table = SynthRegistry.packageOf('FaustFlute')!.params;
    const of = (stored: object) => Object.fromEntries(ownInstrument(inst(stored)).faustFlute!.params.map((v, i) => [table[i].key, v]));
    const start = Object.fromEntries(table.map((p) => [p.key, p.def]));
    expect(of({ synthType: 'WAMFaustFlute' })).toEqual({ ...start, in_tune: 1 });
    expect(of({ synthType: 'WAMFaustFlute', wam: { moduleUrl: '', pluginState: null, parameterValues: { '/flute/otherParams/mouthPosition': 0.7, '/flute/midi/envAttack': 12, '/flute/midi/bend': 9 } } }))
      .toEqual({ ...start, in_tune: 1, mouth_position: 0.7, attack: 12, bend: 2 });
  });

  it('a typed address elsewhere, or an unlisted one on the old server, stays a plugin that asks', () => {
    for (const moduleUrl of ['https://example.org/wam2/packages/obxd/index.js', 'https://mainline.i3s.unice.fr/wam2/packages/other/index.js']) {
      const own = inst({ synthType: 'WAM', wam: { moduleUrl, pluginState: null } });
      expect(ownInstrument(own)).toBe(own);
    }
  });

  it('an amp played as an instrument loads the copy on our own site', () => {
    const own = ownInstrument(inst({ synthType: 'WAM', wam: { moduleUrl: 'https://mainline.i3s.unice.fr/wam2/packages/GuitarAmpSim60s/index.js', pluginState: null, parameterValues: { a: 1 } } }));
    expect(own).toMatchObject({ synthType: 'WAM', volume: -12, wam: { moduleUrl: '/wam/GuitarAmpSim60s/index.js', parameterValues: { a: 1 } } });
  });

  it('converts the instrument\'s effects as well', () => {
    expect(ownInstrument(inst({ synthType: 'Sampler', effects: [fx('WAMGraphicEQ')] })).effects.map((e) => e.type)).toEqual(['EQ8Band']);
  });
});

it('says once what changed, for the whole song', () => {
  withUniqueEffectIds([fx('WAMGraphicEQ', {}, { id: 'a' }), fx('WAMGraphicEQ', {}, { id: 'b' }), fx('WAMPedalboard', {}, { id: 'c' })]);
  vi.advanceTimersByTime(500);
  ownInstrument({ id: 1, synthType: 'WAMOBXd' });
  vi.advanceTimersByTime(5000);
  const said = useNotificationStore.getState().notifications.map((n) => n.message);
  expect(said).toEqual(['This song used plugins from another server. Built in now: Graphic Equalizer. Built in now, with a slightly different sound: OB-Xd. No longer there: Pedalboard. Save the song to keep the change.']);
});
