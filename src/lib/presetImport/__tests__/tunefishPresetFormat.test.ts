/**
 * Tunefish 4 programs through the preset registry. Fixture: the shipped tf4programs/program1.txt "DryBass" (GPL-3,
 * third-party/tunefish/COPYING), copied from third-party/tunefish/patches/tf4programs/program1.txt.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const setParameters = vi.fn();
const applyConfig = vi.fn();
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ instancesOf: () => [{ setParameters, applyConfig }] }) }));

import { presetFormatFor } from '../index';
import { TUNEFISH_PARAMS } from '../tables/tunefishParams';
import { DEFAULT_TUNEFISH } from '@/types/tunefishInstrument';

const FILE = 'src/lib/import/__tests__/fixtures/tunefish/program1.txt';
const bytes = new Uint8Array(readFileSync(resolve(__dirname, '../../../..', FILE)));
const at = (key: string) => TUNEFISH_PARAMS.findIndex((p) => p[0] === key);

describe('Tunefish program preset format', () => {
  it('is picked by the registry and gives a full config plus all 112 engine values', async () => {
    const format = presetFormatFor(bytes, 'program1.txt');
    expect(format?.id).toBe('tunefish-program');
    const { presets, errors } = await format!.parse(bytes, 'program1.txt');
    expect(errors).toEqual([]);
    expect(presets).toHaveLength(1);
    const { name, config } = presets[0];
    expect(name).toBe('DryBass');
    expect(config!.tunefish).toMatchObject({ globalGain: 0.494949, genBandwidth: 1, genOctave: 0.75, lpFilterCutoff: 0.606061 });
    for (const key of Object.keys(DEFAULT_TUNEFISH)) expect(typeof (config!.tunefish as unknown as Record<string, unknown>)[key]).toBe('number');
    const values = config!.xrns!.parameters!;
    expect(values).toHaveLength(112);
    // Envelope values the app config cannot hold arrive in the full array
    expect(values[at('Env1Dec')]).toBe(0.262626);
    expect(values[at('Lfo1Rate')]).toBe(0.5);
  });

  it('survives a JSON save/reload and reaches the engine on apply', async () => {
    const format = presetFormatFor(bytes, 'program1.txt')!;
    const preset = (await format.parse(bytes, 'program1.txt')).presets[0];
    const saved = JSON.parse(JSON.stringify(preset));
    expect(saved).toEqual(preset);
    const update = vi.fn();
    expect(await format.apply(saved, { instrumentId: 1, update })).toBeNull();
    expect(setParameters).toHaveBeenCalledWith(preset.config!.xrns!.parameters);
    expect(applyConfig).toHaveBeenCalledWith(preset.config!.tunefish);
    expect(update).toHaveBeenCalledWith({ tunefish: preset.config!.tunefish, xrns: preset.config!.xrns });
  });
});
