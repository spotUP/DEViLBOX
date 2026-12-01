/**
 * Calf Monosynth presets.xml through the preset registry. Fixture: the shipped Calf Studio Gear presets.xml (LGPL),
 * copied from third-party/calf-studio-gear/presets.xml: 77 presets, 21 for plugin="monosynth", first "Synth Brass".
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const applyConfig = vi.fn();
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ instancesOf: () => [{ applyConfig }] }) }));

import { presetFormatFor } from '../index';
import { DEFAULT_CALF_MONO } from '@engine/calf-mono/CalfMonoSynth';

const FILE = 'src/lib/import/__tests__/fixtures/calf/presets.xml';
const bytes = new Uint8Array(readFileSync(resolve(__dirname, '../../../..', FILE)));

describe('Calf Monosynth presets.xml preset format', () => {
  it('is picked by the registry and gives one full CalfMono config per monosynth preset', async () => {
    const format = presetFormatFor(bytes, 'presets.xml');
    expect(format?.id).toBe('calf-mono-presets');
    const { presets, errors } = await format!.parse(bytes, 'presets.xml');
    expect(errors).toEqual([]);
    expect(presets).toHaveLength(21);
    const brass = presets[0];
    expect(brass.name).toBe('Synth Brass');
    const cfg = brass.config!.calfMono!;
    expect(cfg.cutoff).toBeCloseTo(661.957);
    expect(cfg.filter).toBe(2); // written as "Filter" in the file
    expect(cfg.adsrA).toBeCloseTo(84.5126);
    for (const key of Object.keys(DEFAULT_CALF_MONO)) expect(typeof (cfg as Record<string, unknown>)[key]).toBe('number');
  });

  it('survives a JSON save/reload and reaches the engine on apply', async () => {
    const format = presetFormatFor(bytes, 'presets.xml')!;
    const preset = (await format.parse(bytes, 'presets.xml')).presets[1];
    const saved = JSON.parse(JSON.stringify(preset));
    expect(saved).toEqual(preset);
    const update = vi.fn();
    expect(await format.apply(saved, { instrumentId: 1, update })).toBeNull();
    expect(applyConfig).toHaveBeenCalledWith(preset.config!.calfMono);
    expect(update).toHaveBeenCalledWith({ calfMono: preset.config!.calfMono });
  });
});
