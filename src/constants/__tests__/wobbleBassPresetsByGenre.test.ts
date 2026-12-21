/**
 * Owner 2026-12-21: "the wobble bass needs way more presets as well for genres". The preset dropdown reads
 * FACTORY_PRESETS, where only three Wobble Bass entries were listed: the synth's own list never reached it.
 */
import { describe, it, expect } from 'vitest';
import { groupPresets } from '@lib/presets/presetGroups';
import type { WobbleBassConfig } from '@typedefs/instrument';
import { WOBBLE_BASS_PRESETS } from '../synthPresets/wobbleBass';
import { FACTORY_PRESETS, PRESET_CATEGORIES, getFactoryPresetGroupKey, getFirstPresetForSynthType } from '../factoryPresets';

const listed = FACTORY_PRESETS.filter((p) => p.synthType === 'WobbleBass');

describe('Wobble Bass presets in the preset dropdown', () => {
  it('lists every preset, all in a genre submenu', () => {
    for (const p of WOBBLE_BASS_PRESETS) expect(listed.find((e) => e.name === p.name)?.wobbleBass, p.name).toEqual(p.config);
    const menu = groupPresets(listed, getFactoryPresetGroupKey);
    expect(menu.items).toEqual([]);
    expect(menu.groups.map((g) => g.label)).toEqual([...new Set(WOBBLE_BASS_PRESETS.map((p) => p.genre))]);
    for (const g of menu.groups) expect(g.items.length, g.label).toBeGreaterThan(1);
    expect(PRESET_CATEGORIES['Wobble Bass'].map((p) => p.name)).toEqual(WOBBLE_BASS_PRESETS.map((p) => p.name));
  });

  it('has no two presets with the same name, id or config', () => {
    expect(new Set(listed.map((p) => p.name)).size).toBe(listed.length);
    expect(new Set(WOBBLE_BASS_PRESETS.map((p) => p.id)).size).toBe(WOBBLE_BASS_PRESETS.length);
    expect(new Set(listed.map((p) => JSON.stringify(p.wobbleBass))).size).toBe(listed.length);
  });

  it('keeps the sound of the mode tabs and of a new instrument', () => {
    const first = (mode: string) => WOBBLE_BASS_PRESETS.find((p) => (p.config as unknown as WobbleBassConfig).mode === mode)?.name;
    expect(['classic', 'reese', 'fm', 'growl', 'hybrid'].map(first))
      .toEqual(['Classic Dubstep', 'Reese Bass', 'Neuro Bass', 'Filthy Growl', 'Hybrid Monster']);
    expect(getFirstPresetForSynthType('WobbleBass')?.name).toBe('Classic Wobble');
  });
});
