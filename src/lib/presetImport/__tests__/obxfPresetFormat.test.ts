/**
 * OB-Xf .fxp through the preset registry. Fixture: Flute.fxp, copied from
 * third-party/OB-Xf-main/assets/installer/Surge Synth Team/OB-Xf/Patches/Winds (John Valentine, CC0 / Public Domain).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const setParameter = vi.fn();
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ instancesOf: () => [{ setParameter }] }) }));

import { presetFormatFor } from '../index';
import { OBXF_PARAMETER_ORDER, OBXF_PARAM_ID } from '@engine/vstbridge/obxfParams';
import { SYNTH_REGISTRY } from '@engine/vstbridge/synth-registry';

const FILE = 'src/lib/import/__tests__/fixtures/obxf/Flute.fxp';
const bytes = new Uint8Array(readFileSync(resolve(__dirname, '../../../..', FILE)));

describe('OB-Xf .fxp preset format', () => {
  it('is picked by the registry (not Surge) and gives the OB-Xf parameters by name', async () => {
    const format = presetFormatFor(bytes, 'Flute.fxp');
    expect(format?.id).toBe('obxf-fxp');
    const { presets, errors } = await format!.parse(bytes, 'Flute.fxp');
    expect(errors).toEqual([]);
    expect(presets).toHaveLength(1);
    expect(presets[0].name).toBe('Flute');
    const parameters = presets[0].config!.parameters as Record<string, number>;
    expect(parameters.Volume).toBeCloseTo(0.6);
    expect(parameters.Osc1PulseWave).toBe(1);
    expect(parameters.UnisonDetune).toBeCloseTo(0.25);
    for (const key of Object.keys(parameters)) expect(OBXF_PARAM_ID[key]).toBeTypeOf('number');
    expect(Object.keys(parameters).length).toBeGreaterThan(80);
  });

  it('matches the WASM enum size and the OB-Xf descriptor re-applies config.parameters', () => {
    expect(OBXF_PARAMETER_ORDER).toHaveLength(94);
    const desc = SYNTH_REGISTRY.get('OBXf')!;
    expect(desc.configKey).toBe('parameters');
    expect(desc.paramMapping?.FilterCutoff).toBe(OBXF_PARAMETER_ORDER.indexOf('FilterCutoff'));
  });

  it('survives a JSON save/reload and reaches the engine and the editor config on apply', async () => {
    const format = presetFormatFor(bytes, 'Flute.fxp')!;
    const preset = (await format.parse(bytes, 'Flute.fxp')).presets[0];
    const saved = JSON.parse(JSON.stringify(preset));
    expect(saved).toEqual(preset);
    const update = vi.fn();
    expect(await format.apply(saved, { instrumentId: 1, update })).toBeNull();
    expect(setParameter).toHaveBeenCalledWith(OBXF_PARAM_ID.Volume, preset.config!.parameters!.Volume);
    expect(update).toHaveBeenCalledWith({ parameters: preset.config!.parameters });
  });
});
