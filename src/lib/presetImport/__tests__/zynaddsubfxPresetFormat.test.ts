/**
 * ZynAddSubFX .xiz through the preset registry. Fixture: the shipped Zyn bank instrument public/zynaddsubfx/presets/voiced-saw.xml
 * ("Voiced Saw", Will Godfrey, GPL V2 or later) gzipped with `gzip -9 -n`, which is all a .xiz is. No original .xiz is in the repo.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const loadXmlText = vi.fn();
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ instancesOf: () => [{ loadXmlText }] }) }));

import { presetFormatFor } from '../index';
import { ZYNTHIAN_PRESETS } from '@constants/zynthianPresets';

const root = resolve(__dirname, '../../../..');
const bytes = new Uint8Array(readFileSync(resolve(root, 'src/lib/import/__tests__/fixtures/zyn/voiced-saw.xiz')));

describe('ZynAddSubFX .xiz preset format', () => {
  it('is picked by the registry and carries the whole instrument document', async () => {
    const format = presetFormatFor(bytes, 'voiced-saw.xiz');
    expect(format?.id).toBe('zynaddsubfx-xiz');
    const { presets, errors } = await format!.parse(bytes, 'voiced-saw.xiz');
    expect(errors).toEqual([]);
    expect(presets).toHaveLength(1);
    expect(presets[0].name).toBe('Voiced Saw');
    const xml = presets[0].config!.zynaddsubfxXml!;
    expect(xml).toContain('<BASE_PARAMETERS>');
    expect(xml).toContain('<INSTRUMENT>');
    expect(xml).toContain('ADD_SYNTH_PARAMETERS');
  });

  it('survives a JSON save/reload and reaches the engine on apply', async () => {
    const format = presetFormatFor(bytes, 'voiced-saw.xiz')!;
    const preset = (await format.parse(bytes, 'voiced-saw.xiz')).presets[0];
    const saved = JSON.parse(JSON.stringify(preset));
    expect(saved).toEqual(preset);
    const update = vi.fn();
    expect(await format.apply(saved, { instrumentId: 1, update })).toBeNull();
    expect(loadXmlText).toHaveBeenCalledWith(preset.config!.zynaddsubfxXml);
    expect(update).toHaveBeenCalledWith({ zynaddsubfxXml: preset.config!.zynaddsubfxXml });
  });

  it('takes a plain .xml Zyn bank instrument, not the Calf .xml format', async () => {
    const xmlBytes = new Uint8Array(readFileSync(resolve(root, 'public/zynaddsubfx/presets/analog-pad.xml')));
    const format = presetFormatFor(xmlBytes, 'analog-pad.xml');
    expect(format?.id).toBe('zynaddsubfx-xiz');
    const { presets, errors } = await format!.parse(xmlBytes, 'analog-pad.xml');
    expect(errors).toEqual([]);
    expect(presets[0].config!.zynaddsubfxXml).toContain('<INSTRUMENT>');
  });

  it('every bundled Zyn preset pick clears an imported instrument document', () => {
    const zynPicks = ZYNTHIAN_PRESETS.filter((p) => p.synthType === 'ZynAddSubFX');
    expect(zynPicks.length).toBeGreaterThan(0);
    for (const pick of zynPicks) {
      expect(Object.prototype.hasOwnProperty.call(pick, 'zynaddsubfxXml')).toBe(true);
      expect(pick.zynaddsubfxXml).toBeUndefined();
    }
  });
});
