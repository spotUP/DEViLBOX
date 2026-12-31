import { describe, expect, it } from 'vitest';
import * as helm from '../parsers/helm';
import { HELM_PARAMETER_ORDER } from '../../helmPresetLoader';
import { HELM_PARAM_RANGES } from '../tables/helmParams';
import { bytes, expectParseError, filesIn, read } from './helpers';

const synthetic = (settings: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  bytes(JSON.stringify({ synth_version: '0.9.0', patch_name: 'Test Pad', folder_name: 'Pad', author: 'me', settings, ...extra }));

describe('Helm .helm parser', () => {
  it('sniff accepts a helm patch and rejects a Vital preset and random bytes', () => {
    expect(helm.sniff(synthetic({ cutoff: 60 }), 'x.helm')).toBe(true);
    expect(helm.sniff(bytes('{"preset_name":"v","settings":{"volume":1}}'), 'x.vital')).toBe(false);
    expect(helm.sniff(new Uint8Array([1, 2, 3, 4]), 'x.helm')).toBe(false);
  });

  it('parses a synthetic patch: name, values, clamping and defaults, unknown keys and connections reported', () => {
    const [p] = helm.parse(synthetic({ cutoff: 999, amp_attack: 0.5, distortion_drive: 50, bogus_key: 1, modulations: [
      { source: 'mono_lfo_1', destination: 'cutoff', amount: 12 }, { source: 'lfo_1', destination: 'cutoff', amount: 1 },
    ] }), 'Pad/My Pad.helm');
    // SynthBase::loadFromFile names a patch after its file, not after its patch_name
    expect(p.name).toBe('My Pad');
    expect(p.synthType).toBe('Helm');
    const params = p.config.parameters as Record<string, number>;
    expect(params.amp_attack).toBe(0.5);
    // Helm plays what lies beyond the knob, as far as a modulation could move it
    expect(params.distortion_drive).toBe(50);
    expect(params.cutoff).toBe(127 + (127 - 28));
    expect(p.warnings.join('\n')).toMatch(/cutoff: 999 clamped/);
    // LoadSave::loadControls sets a control the file leaves out to its default
    expect(params.resonance).toBe(HELM_PARAM_RANGES.resonance[2]);
    expect(params['mod:mono_lfo_1>cutoff']).toBe(12);
    expect(p.warnings.join('\n')).toMatch(/bogus_key: unknown Helm parameter/);
    expect(p.warnings.join('\n')).toMatch(/lfo_1 to cutoff: Helm has no such modulation/);
  });

  it('upgrades the legacy osc_mix setting the way load_save.cpp does', () => {
    const [p] = helm.parse(synthetic({ osc_mix: 0.25 }, { synth_version: '0.5.0' }), 'a.helm');
    const params = p.config.parameters as Record<string, number>;
    // Through 0.8.6 the volumes are changed once more: sqrt(v^2 * sqrt(0.5 / ((voices + 1) / 2))), 0 voices when left out
    expect(params.osc_1_volume).toBeCloseTo(Math.sqrt(0.75), 6);
    expect(params.osc_2_volume).toBeCloseTo(Math.sqrt(0.25), 6);
  });

  it('a modulation of the old mixer moves both volumes, one of the old saturation moves the distortion', () => {
    const [p] = helm.parse(synthetic({ filter_type: 4, filter_saturation: 3, modulations: [
      { source: 'mod_envelope', destination: 'osc_mix', amount: 0.5 }, { source: 'velocity', destination: 'filter_saturation', amount: 2 },
    ] }, { synth_version: '0.5.0' }), 'a.helm');
    expect(p.warnings).toEqual([]);
    expect(p.config.parameters).toMatchObject({
      'mod:mod_envelope>osc_1_volume': -0.5, 'mod:mod_envelope>osc_2_volume': 0.5, 'mod:velocity>distortion_drive': 2,
      filter_on: 1, filter_style: 2, filter_shelf: 2, distortion_on: 1, distortion_drive: 15, filter_drive: -12,
    });
  });

  it('no value goes further beyond the Helm parameter table than a modulation can', () => {
    const [p] = helm.parse(synthetic(Object.fromEntries(HELM_PARAMETER_ORDER.filter((n) => n in HELM_PARAM_RANGES).map((n) => [n, 1e9]))), 'a.helm');
    for (const [k, v] of Object.entries(p.config.parameters as Record<string, number>)) {
      const [min, max] = HELM_PARAM_RANGES[k];
      expect(v).toBeLessThanOrEqual(max + (max - min));
      expect(v).toBeGreaterThanOrEqual(min);
    }
  });

  it('the loader parameter list and the upstream table agree (coverage)', () => {
    const missing = HELM_PARAMETER_ORDER.filter((n) => !(n in HELM_PARAM_RANGES));
    expect(missing).toEqual([]);
    // Settings of older versions, which load_save.cpp turns into others; the engine has no control for them
    expect(Object.keys(HELM_PARAM_RANGES).filter((n) => !(HELM_PARAMETER_ORDER as readonly string[]).includes(n))).toEqual(['filter_saturation', 'filter_type', 'osc_mix']);
  });

  it('round trip serialize -> parse keeps every parameter', () => {
    const src = { cutoff: 64.5, amp_sustain: 0.3, osc_1_waveform: 4, step_seq_07: 0.75, 'mod:step_sequencer>cutoff': -20 };
    const out = helm.parse(helm.serialize({ parameters: src }, 'RT'), 'RT.helm')[0];
    expect(out.name).toBe('RT');
    expect(out.config.parameters).toMatchObject(src);
    expect(Object.keys(out.config.parameters as object).filter((k) => k.startsWith('mod:'))).toEqual(['mod:step_sequencer>cutoff']);
  });

  it('shipped factory presets parse and map every key (skipped when third-party/helm-master is absent)', () => {
    const files = filesIn('third-party/helm-master/patches', '.helm');
    if (files.length === 0) return;
    let unknown = 0;
    for (const f of files) {
      const [p] = helm.parse(read(f), f);
      unknown += p.warnings.filter((w) => /unknown Helm parameter/.test(w)).length;
      expect(Object.keys(p.config.parameters as object).length).toBeGreaterThan(50);
    }
    expect(unknown).toBe(0);
  });

  it('malformed input throws ParseError', () => {
    expectParseError(() => helm.parse(bytes('not json'), 'a.helm'));
    expectParseError(() => helm.parse(bytes('[1,2]'), 'a.helm'));
    expectParseError(() => helm.parse(new Uint8Array(0), 'a.helm'));
    expectParseError(() => helm.parse(bytes('{"patch_name":"x","settings":{"nothing":1}}'), 'a.helm'));
    expectParseError(() => helm.parse(bytes('{"patch_name":"x"}'), 'a.helm'));
  });
});
