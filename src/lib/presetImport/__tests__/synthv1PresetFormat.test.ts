/**
 * synthv1 preset import through the preset registry. No real .synthv1 file exists in the repo or vendored tree
 * (third-party/synthv1 ships none), so the input is the exact file layout upstream savePreset writes
 * (synthv1_param.cpp), produced by the parser's own serialize() from a changed value set.
 */
import { describe, it, expect, vi } from 'vitest';
import { presetFormatFor } from '../index';
import * as sv1 from '../parsers/synthv1';
import { SYNTHV1_PARAMS } from '../tables/synthv1Params';
import { CONFIG_KEYS } from '@engine/synthv1/SynthV1Synth';

const applyConfig = vi.fn();
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ instancesOf: () => [{ applyConfig }] }),
}));

const bytes = sv1.serialize({ synthv1: { dcf1Cutoff: 0.31, dco1Shape1: 2 } }, 'Test Lead');

describe('synthv1 preset format', () => {
  it('is picked for a .synthv1 file and fills every config key', async () => {
    const format = presetFormatFor(bytes, 'lead.synthv1');
    expect(format?.id).toBe('synthv1-preset');
    const { presets, errors } = await format!.parse(bytes, 'lead.synthv1');
    expect(errors).toEqual([]);
    expect(presets).toHaveLength(1);
    expect(presets[0].name).toBe('Test Lead');
    const config = presets[0].config!.synthv1 as unknown as Record<string, number>;
    for (const key of CONFIG_KEYS) expect(typeof config[key]).toBe('number');
    expect(config.dcf1Cutoff).toBeCloseTo(0.31);
    expect(config.dco1Shape1).toBe(2);
    expect(SYNTHV1_PARAMS.length).toBeGreaterThan(100);
  });

  it('survives a JSON save/reload and reaches the engine on apply', async () => {
    const format = presetFormatFor(bytes, 'lead.synthv1')!;
    const preset = (await format.parse(bytes, 'lead.synthv1')).presets[0];
    const saved = JSON.parse(JSON.stringify(preset));
    expect(saved).toEqual(preset);
    const update = vi.fn();
    expect(await format.apply(saved, { instrumentId: 1, update })).toBeNull();
    expect(applyConfig).toHaveBeenCalledWith(preset.config!.synthv1);
    expect(update).toHaveBeenCalledWith({ synthv1: preset.config!.synthv1 });
  });
});
