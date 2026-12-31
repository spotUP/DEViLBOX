/**
 * A Helm .helm patch goes through the preset registry: presetFormatFor picks the Helm format, the instrument config
 * carries the parameters, and apply sets them on every instance by their engine id. Engine is a stub; the ids are checked
 * against the shipped engine in src/engine/vstbridge/__tests__/helmNamesReachTheirControl.test.ts.
 * Fixture: factory patch "MT Octaves" by Matt Tytel (CC BY 4.0), copied from third-party/helm-master/patches.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const setParameter = vi.fn();
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ instancesOf: () => [{ setParameter }] }) }));

import { presetFormatFor } from '../index';
import { HELM_PARAM_ID } from '../../helmPresetLoader';
import { SYNTH_REGISTRY } from '@engine/vstbridge/synth-registry';

const FILE = 'src/lib/import/__tests__/fixtures/helm/MT Octaves.helm';

describe('Helm .helm preset format', () => {
  it('is picked by the registry, parsed to a Helm config and applied to the synth', async () => {
    const bytes = new Uint8Array(readFileSync(resolve(__dirname, '../../../..', FILE)));
    const format = presetFormatFor(bytes, 'MT Octaves.helm');
    expect(format?.id).toBe('helm-patch');
    const { presets, errors } = await format!.parse(bytes, 'MT Octaves.helm');
    expect(errors).toEqual([]);
    const preset = presets[0];
    // Its patch_name says "Octaves0"; Helm shows the name of the file
    expect(preset.name).toBe('MT Octaves');
    const parameters = preset.config?.parameters as Record<string, number>;
    expect(Object.keys(parameters).length).toBeGreaterThan(50);

    const update = vi.fn();
    expect(await format!.apply(preset, { instrumentId: 1, update })).toBeNull();
    expect(setParameter).toHaveBeenCalledWith(HELM_PARAM_ID.cutoff, parameters.cutoff);
    expect(update).toHaveBeenCalledWith({ parameters });
  });

  it('the Helm descriptor re-applies saved parameters by the same ids', () => {
    const d = SYNTH_REGISTRY.get('Helm');
    expect(d?.configKey).toBe('parameters');
    expect(d?.paramMapping?.cutoff).toBe(HELM_PARAM_ID.cutoff);
  });
});
