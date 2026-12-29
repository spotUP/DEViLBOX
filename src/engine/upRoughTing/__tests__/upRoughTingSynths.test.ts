/** The synth presets of Up Rough Ting in the config: the ten sounds reach the core as they are, and one turned control changes only itself. No wasm. */
import { describe, expect, it } from 'vitest';
import { HYBRID_PARAMS } from '@engine/amigahybrid/amigaHybridParams';
import { UP_ROUGH_TING_PARAMS, type UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import { tingRange, tingSynthOf, tingValue, withTingSound, withTingSynth, withTingValue, withoutTingHeard } from '@engine/upRoughTing/upRoughTingKit';
import { TING_SYNTH_CONTROLS, TING_SYNTH_NAMES, TING_SYNTH_RANGES, tingSynthKnob, tingSynthValues } from '@engine/upRoughTing/upRoughTingSynths';
import { upRoughTingValues } from '@engine/upRoughTing/UpRoughTingSynth';

const sent = (config: UpRoughTingConfig, preset: number, id: number): number | undefined => tingSynthValues(config).find((v) => v[0] === preset && v[1] === id)?.[2];

describe('Up Rough Ting synth presets', () => {
  it('an untouched kit sends each of the ten sounds, never the plain voice in their place', () => {
    const values = tingSynthValues({});
    // every patch byte and the six of the table, once a preset
    for (let preset = 0; preset < 12; preset++) expect(values.filter((v) => v[0] === preset).map((v) => v[1])).toEqual(Array.from({ length: 54 }, (_, id) => id));
    expect([0, 2, 12, 13, 21, 48, 52, 53].map((id) => sent({}, 0, id))).toEqual([230, -24, 3, 0, 105, 60, 31, 50]); // Rust Bass
    expect([0, 12, 29, 19, 22].map((id) => sent({}, 3, id))).toEqual([120, 6, 90, 25, 170]); // Wire Acid
    expect([31, 30, 32, 52, 53].map((id) => sent({}, 9, id))).toEqual([2, 165, 255, 2, 42]); // Dub Siren
    for (const plain of [10, 11]) expect(Array.from({ length: 48 }, (_, id) => sent({}, plain, id))).toEqual(TING_SYNTH_RANGES.map((r) => r[2]));
    // no two of the ten are the same sound
    const sounds = Array.from({ length: 10 }, (_, preset) => JSON.stringify(values.filter((v) => v[0] === preset).map((v) => v[2])));
    expect(new Set(sounds).size).toBe(10);
    expect(TING_SYNTH_NAMES.slice(0, 10)).toEqual(['Rust Bass', 'Rubber Bass', 'Wide Lead', 'Wire Acid', 'Hollow Lead', 'Tin Pluck', 'Floor Drop', 'Slow Siren', 'Two Tone Siren', 'Dub Siren']);
  });

  it('the synth goes to the core as block 3, after the pads, groups and master', () => {
    const all = upRoughTingValues({});
    const before = (['pad', 'group', 'master'] as const).reduce((n, block) => n + UP_ROUGH_TING_PARAMS[block].length * (block === 'pad' ? 48 : block === 'group' ? 4 : 1), 0);
    expect(all).toHaveLength(before + 12 * 54);
    expect(all.slice(0, before).every((v) => v[0] < 3)).toBe(true);
    expect(all.slice(before).map((v) => v.slice(1))).toEqual(tingSynthValues({}));
    expect(all.slice(before).every((v) => v[0] === 3)).toBe(true);
  });

  it('a turned control changes only itself; the three switches travel as one number', () => {
    let config = withTingValue({}, 'synth', 3, 'driveOn', 0);
    expect(sent(config, 3, 12)).toBe(2);
    config = withTingValue(config, 'synth', 3, 'cutoff', 200);
    expect(config.synth).toEqual({ 3: { driveOn: 0, cutoff: 200 } });
    const moved = tingSynthValues(config).filter((v, i) => v[2] !== tingSynthValues({})[i][2]);
    expect(moved).toEqual([[3, 12, 2], [3, 21, 200]]);
    expect(tingValue(config, 'synth', 3, 'resonance')).toBe(170);
    expect(tingValue(config, 'synth', 0, 'oscillator2On')).toBe(1);
  });

  it('keeps the ranges of the core: no sends, four wavetables, and every row of the Hybrid patch is there', () => {
    expect(TING_SYNTH_CONTROLS.slice(0, HYBRID_PARAMS[1].length).map((c) => c.key)).toEqual(HYBRID_PARAMS[1].map((p) => p.key));
    expect(TING_SYNTH_CONTROLS.slice(HYBRID_PARAMS[1].length).map((c) => c.key)).toEqual(UP_ROUGH_TING_PARAMS.synth.map((p) => p.key));
    expect(withTingValue({}, 'synth', 0, 'sendReverb', 200).synth?.[0]?.sendReverb).toBe(0);
    expect(withTingValue({}, 'synth', 0, 'oscillator1Wave', 9).synth?.[0]?.oscillator1Wave).toBe(8);
    expect(tingRange({}, 'synth', 0, 'unisonVoices')).toEqual([1, 7]);
    expect(TING_SYNTH_CONTROLS.find((c) => c.key === 'oscillator1Wave')?.options).toEqual(['Saw', 'Pulse', 'Triangle', 'Sine', 'Noise', 'Saw To Square', 'Growing Harmonics', 'Formant Sweep', 'Organ Drawbars']);
    // a value from a file that is out of range goes to the core inside it
    expect(sent({ synth: { 0: { cutoff: 999, sendDelay1: 80 } } }, 0, 21)).toBe(255);
    expect(sent({ synth: { 0: { cutoff: 999, sendDelay1: 80 } } }, 0, 4)).toBe(0);
  });

  it('Knob X and Knob Y name the control the core moves: the place in the list', () => {
    const names = (preset: number) => [tingSynthKnob({}, preset - 1, 'knobX').key, tingSynthKnob({}, preset - 1, 'knobY').key];
    expect(names(1)).toEqual(['cutoff', 'age']);
    expect(names(3)).toEqual(['cutoff', 'unisonDetune']);
    expect(names(5)).toEqual(['cutoff', 'lfoToPulseWidth']);
    expect(names(6)).toEqual(['phaseModulation', 'decay']);
    expect(names(7)).toEqual(['decay', 'pitchEnvelopeAmount']);
    expect(names(8)).toEqual(['transpose', 'lfoRate']);
    expect(names(11)).toEqual(['cutoff', 'resonance']);
    expect(TING_SYNTH_CONTROLS.find((c) => c.key === 'knobX')?.options).toHaveLength(54);
    expect(TING_SYNTH_CONTROLS.find((c) => c.key === 'knobX')?.options?.[31]).toBe('Filter: Cutoff');
  });

  it('a pad becomes a synth pad and a sample pad again, and Cancel of the list takes either back', () => {
    const sound = { number: 1, name: 'one', rate: 22050, channels: 1 as const, pcm: btoa('\0'.repeat(300)) };
    const kit: UpRoughTingConfig = { pad: { 0: { sound: 1, amplitude: 90 } }, sounds: [sound] };
    const synth = withTingSynth(kit, 0, 3);
    expect(synth.pad?.[0]).toEqual({ sound: 1, amplitude: 90, source: 1, synthPreset: 3 });
    expect(tingSynthOf(synth, 0)).toBe(3);
    expect(tingSynthOf(kit, 0)).toBe(0);
    expect(withoutTingHeard(synth, kit.sounds!, [{ pad: 0, before: kit.pad![0], after: synth.pad![0] }]).pad?.[0]).toEqual(kit.pad![0]);
    const sample = withTingSound(synth, 0, 1);
    expect(tingSynthOf(sample, 0)).toBe(0);
    expect(sample.pad?.[0]?.amplitude).toBe(90);
    expect(tingSynthOf(withoutTingHeard(sample, synth.sounds!, [{ pad: 0, before: synth.pad![0], after: sample.pad![0] }]), 0)).toBe(3);
  });
});
