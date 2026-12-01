/**
 * amsynth bank import through the preset registry, on the real factory bank (third-party/amsynth-master/data/banks,
 * GPL-2.0, amsynth project). The instrument keeps the whole sound in config.amsynth, so JSON save/reload restores it.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { presetFormatFor } from '../index';
import { AMSYNTH_PARAMS } from '../tables/amsynthParams';

const applyConfig = vi.fn();
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ instancesOf: () => [{ applyConfig }] }),
}));

const FILE = 'src/lib/import/__tests__/fixtures/amsynth/amsynth_factory.bank';
const bytes = new Uint8Array(readFileSync(resolve(__dirname, '../../../..', FILE)));

describe('amsynth preset format', () => {
  it('is picked for a .bank file and parses every preset with every parameter', async () => {
    const format = presetFormatFor(bytes, 'amsynth_factory.bank');
    expect(format?.id).toBe('amsynth-bank');
    const { presets, errors } = await format!.parse(bytes, 'amsynth_factory.bank');
    expect(errors).toEqual([]);
    expect(presets.length).toBe(26);
    expect(presets[0].name).toBe('Derren 1');
    const config = presets[0].config!.amsynth as Record<string, number>;
    expect(Object.keys(config).length).toBe(AMSYNTH_PARAMS.length);
    expect(config.ampAttack).toBeCloseTo(0.15);
    expect(config.filterCutoff).toBeCloseTo(-0.358078);
    // Missing in the factory bank: amsynth's own default, not the DEViLBOX one
    expect(config.filterKbdTrack).toBe(1);
  });

  it('survives a JSON save/reload and reaches the engine on apply', async () => {
    const format = presetFormatFor(bytes, 'amsynth_factory.bank')!;
    const preset = (await format.parse(bytes, 'amsynth_factory.bank')).presets[1];
    const saved = JSON.parse(JSON.stringify(preset));
    expect(saved).toEqual(preset);
    const update = vi.fn();
    expect(await format.apply(saved, { instrumentId: 1, update })).toBeNull();
    expect(applyConfig).toHaveBeenCalledWith(preset.config!.amsynth);
    expect(update).toHaveBeenCalledWith({ amsynth: preset.config!.amsynth });
  });
});
