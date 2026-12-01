import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { importPresetFiles, isPresetFile, presetFileExtensions } from '../index';
import { CZ101_TONE_NAME_PARAM, CZ101_TONE_PARAM } from '@engine/cz101/cz101Sysex';
import { migrateUserPresetsV3 } from '@/lib/persistence/migrations/userPresetsV3';

const fixture = (path: string) => {
  const bytes = readFileSync(resolve(__dirname, '../../../../public/data/sysex', path));
  return new File([bytes], path.split('/').pop()!);
};

describe('importPresetFiles', () => {
  it('reads a real DX7 32-voice bank through the DX7 entry', async () => {
    const result = await importPresetFiles([fixture('dx7/benson-analog1.syx')], { save: false });
    expect(result.errors).toEqual([]);
    expect(result.presets).toHaveLength(1);
    expect(result.presets[0].synthType).toBe('DX7');
    expect(result.presets[0].config?.dx7?.sysex).toBeTruthy();
    expect(result.presets[0].notes[0]).toBe('32 voices');
  });

  it('reads a real CZ single-patch dump through the CZ entry, the tone in the config', async () => {
    const result = await importPresetFiles([fixture('cz-pack-1/Afterxylo.syx')], { save: false });
    expect(result.errors).toEqual([]);
    expect(result.presets).toHaveLength(1);
    const params = result.presets[0].config?.parameters as Record<string, unknown>;
    expect(result.presets[0].synthType).toBe('CZ101');
    expect(typeof params[CZ101_TONE_PARAM]).toBe('string');
    expect((params[CZ101_TONE_PARAM] as string).length).toBeGreaterThan(100);
    expect(params[CZ101_TONE_NAME_PARAM]).toBe(result.presets[0].name);
    expect(result.presets[0].attribution.originalFile).toBe('Afterxylo.syx');
  });

  it('keeps an editor load to its own synth', async () => {
    const result = await importPresetFiles([fixture('cz-pack-1/Afterxylo.syx')], { synthType: 'DX7', save: false });
    expect(result.presets).toHaveLength(0);
    expect(result.errors[0]).toContain('not a DX7 preset file');
  });

  it('lists .syx and .fxp among the preset files', () => {
    expect(presetFileExtensions()).toEqual(expect.arrayContaining(['.syx', '.fxp']));
    expect(isPresetFile('Bank.SYX')).toBe(true);
    expect(isPresetFile('song.mod')).toBe(false);
  });
});

describe('migrateUserPresetsV3', () => {
  it('labels v2 presets by their list and gives them an attribution', () => {
    const state = migrateUserPresetsV3({ userPresets: [{}], rippedPresets: [{}, { origin: 'import', attribution: { author: 'x' } }] });
    expect(state.userPresets).toEqual([{ origin: 'user', attribution: {} }]);
    expect(state.rippedPresets).toEqual([{ origin: 'ripped', attribution: {} }, { origin: 'import', attribution: { author: 'x' } }]);
    expect(migrateUserPresetsV3(undefined)).toBeUndefined();
  });
});
