/**
 * Monique .mlprog through the preset registry. Fixture: "A BASS.mlprog", copied from
 * third-party/monique-monosynth/resources/files/A (Monique factory programs, Surge Synth Team, GPL-3.0 or MIT).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const applyConfig = vi.fn();
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ instancesOf: () => [{ applyConfig }] }) }));

import { presetFormatFor } from '../index';
import { DEFAULT_MONIQUE } from '@engine/monique/MoniqueSynth';

const FILE = 'src/lib/import/__tests__/fixtures/monique/A BASS.mlprog';
const bytes = new Uint8Array(readFileSync(resolve(__dirname, '../../../..', FILE)));

describe('Monique .mlprog preset format', () => {
  it('is picked by the registry and gives one full Monique config', async () => {
    const format = presetFormatFor(bytes, 'A BASS.mlprog');
    expect(format?.id).toBe('monique-mlprog');
    const { presets, errors } = await format!.parse(bytes, 'A BASS.mlprog');
    expect(errors).toEqual([]);
    expect(presets).toHaveLength(1);
    expect(presets[0].name).toBe('A BASS');
    const cfg = presets[0].config!.monique!;
    expect(cfg.volume).toBeCloseTo(0.633);
    expect(cfg.filter1Cutoff).toBeCloseTo(0.12806);
    expect(cfg.osc2Octave).toBeCloseTo(2.851);
    expect(cfg.osc1FmPower).toBeCloseTo(0.397);
    expect(cfg.lfo1Speed).toBe(6);
    for (const key of Object.keys(DEFAULT_MONIQUE)) expect(typeof (cfg as unknown as Record<string, unknown>)[key]).toBe('number');
  });

  it('survives a JSON save/reload and reaches the engine and the editor config on apply', async () => {
    const format = presetFormatFor(bytes, 'A BASS.mlprog')!;
    const preset = (await format.parse(bytes, 'A BASS.mlprog')).presets[0];
    const saved = JSON.parse(JSON.stringify(preset));
    expect(saved).toEqual(preset);
    const update = vi.fn();
    expect(await format.apply(saved, { instrumentId: 1, update })).toBeNull();
    expect(applyConfig).toHaveBeenCalledWith(preset.config!.monique);
    expect(update).toHaveBeenCalledWith({ monique: preset.config!.monique });
  });
});
