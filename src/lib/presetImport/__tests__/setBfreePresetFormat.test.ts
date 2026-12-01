/**
 * setBfree .pgm programmes through the preset registry. Fixture: the shipped setBfree pgm/default.pgm (GPL-2),
 * copied from third-party/setBfree/pgm/default.pgm: programmes 1..110, first "Jazz 1 all", 104 "Jimmy Smith".
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const applyConfig = vi.fn();
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ instancesOf: () => [{ applyConfig }] }) }));

import { presetFormatFor } from '../index';
import { DEFAULT_SETBFREE } from '@engine/setbfree/SetBfreeSynth';

const FILE = 'src/lib/import/__tests__/fixtures/setbfree/default.pgm';
const bytes = new Uint8Array(readFileSync(resolve(__dirname, '../../../..', FILE)));

describe('setBfree .pgm preset format', () => {
  it('is picked by the registry and gives one full SetBfree config per programme', async () => {
    const format = presetFormatFor(bytes, 'default.pgm');
    expect(format?.id).toBe('setbfree-pgm');
    const { presets, errors } = await format!.parse(bytes, 'default.pgm');
    expect(errors).toEqual([]);
    expect(presets).toHaveLength(110);
    const jazz = presets[0].config!.setbfree!;
    expect(presets[0].name).toBe('Jazz 1 all');
    // drawbars="888 0000 000", percvol=soft, rotaryspeed=chorale, vibrato=c3, percharm=3rd
    expect([jazz.upper16, jazz.upper513, jazz.upper8, jazz.upper4]).toEqual([8, 8, 8, 0]);
    expect(jazz).toMatchObject({ percEnable: 1, percVolume: 0, percDecay: 1, percHarmonic: 1, vibratoType: 6, overdriveEnable: 1, leslieSpeed: 0 });
    const smith = presets.find((p) => p.name === 'Jimmy Smith')!.config!.setbfree!;
    expect(smith.percVolume).toBe(DEFAULT_SETBFREE.percVolume); // not named in the programme: app default
    for (const key of Object.keys(DEFAULT_SETBFREE)) expect(typeof (jazz as Record<string, unknown>)[key]).toBe('number');
  });

  it('survives a JSON save/reload and reaches the engine on apply', async () => {
    const format = presetFormatFor(bytes, 'default.pgm')!;
    const preset = (await format.parse(bytes, 'default.pgm')).presets[1];
    const saved = JSON.parse(JSON.stringify(preset));
    expect(saved).toEqual(preset);
    const update = vi.fn();
    expect(await format.apply(saved, { instrumentId: 1, update })).toBeNull();
    expect(applyConfig).toHaveBeenCalledWith(preset.config!.setbfree);
    expect(update).toHaveBeenCalledWith({ setbfree: preset.config!.setbfree });
  });
});
