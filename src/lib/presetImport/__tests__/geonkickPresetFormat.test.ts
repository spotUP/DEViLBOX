/**
 * A Geonkick .gkick file goes through the preset registry: presetFormatFor picks the Geonkick format, the instrument
 * config carries the cleaned preset, and apply hands it to the instrument's own engine. Engine is a stub. Fixture: a shipped preset.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const applied: unknown[] = [];
vi.mock('@engine/geonkick/GeonkickEngine', () => ({ GeonkickEngine: { ofInstrument: () => ({ ready: async () => undefined }) } }));
vi.mock('@engine/geonkick/GeonkickPresetLoader', () => ({ applyGeonkickPreset: (_e: unknown, p: unknown) => applied.push(p) }));

import { presetFormatFor } from '../index';

const FILE = 'public/geonkick/presets/DSoS/Kick.gkick';

describe('Geonkick .gkick preset format', () => {
  it('is picked by the registry, parsed to a Geonkick config and applied to the engine', async () => {
    const bytes = new Uint8Array(readFileSync(resolve(__dirname, '../../../..', FILE)));
    const format = presetFormatFor(bytes, 'Kick.gkick');
    expect(format?.id).toBe('geonkick-gkick');
    const { presets, errors } = await format!.parse(bytes, 'Kick.gkick');
    expect(errors).toEqual([]);
    expect(presets).toHaveLength(1);
    const preset = presets[0];
    expect(preset.synthType).toBe('Geonkick');
    expect(preset.config?.geonkick?.preset).toHaveProperty('osc0');

    const update = vi.fn();
    expect(await format!.apply(preset, { instrumentId: 1, update })).toBeNull();
    expect(applied).toEqual([preset.config?.geonkick?.preset]);
    expect(update).toHaveBeenCalledWith({ geonkick: preset.config?.geonkick });
  });

  it('finds no format for a .gkick that is not a Geonkick preset', () => {
    expect(presetFormatFor(new TextEncoder().encode('{"x":1}'), 'bad.gkick')).toBeUndefined();
  });
});
