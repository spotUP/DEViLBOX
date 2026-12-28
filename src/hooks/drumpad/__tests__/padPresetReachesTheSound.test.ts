/** A preset picked from the drum pad menu played the synth's default sound: its config was written where no engine reads it. */
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
import type { MenuItemType } from '@/components/common/ContextMenu';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import { buildPresetIndex, getAllPresets } from '@/components/drumpad/utils/presetLoader';
import { getPresetsForSynthType } from '@constants/synthPresets/allPresets';
import { PAD_INSTRUMENT_BASE } from '@typedefs/drumpad';
import { useDrumPadStore } from '@stores/useDrumPadStore';
import { usePadContextMenu } from '../usePadContextMenu';

/** The InstrumentConfig field each synth's sound lives in. */
const FIELD: Array<[SynthType, keyof InstrumentConfig]> = [
  ['TB303', 'tb303'], ['DubSiren', 'dubSiren'], ['SpaceLaser', 'spaceLaser'], ['SuperSaw', 'superSaw'], ['PolySynth', 'polySynth'],
  ['Organ', 'organ'], ['DrumMachine', 'drumMachine'], ['PWMSynth', 'pwmSynth'], ['StringMachine', 'stringMachine'],
  ['FormantSynth', 'formantSynth'], ['WobbleBass', 'wobbleBass'], ['HarmonicSynth', 'harmonicSynth'], ['ChipSynth', 'chipSynth'],
  ['Synare', 'synare'], ['Wavetable', 'wavetable'], ['GTUltraSynth', 'gtUltra'], ['V2', 'v2'], ['TunefishSynth', 'tunefish'],
  ['UpRoughSoftsynth', 'upRoughSoftsynth'], ['OidosSynth', 'oidos'],
];
const FLAT: SynthType[] = ['MonoSynth', 'FMSynth', 'ToneAM'];

function click(items: MenuItemType[], id: string): boolean {
  for (const item of items as Array<{ id?: string; onClick?: () => void; submenu?: MenuItemType[] }>) {
    if (item.id === id && item.onClick) { item.onClick(); return true; }
    if (item.submenu && click(item.submenu, id)) return true;
  }
  return false;
}

function pick(synthType: SynthType) {
  const preset = getPresetsForSynthType(synthType)[1];
  const { currentProgramId, programs } = useDrumPadStore.getState();
  const padId = programs.get(currentProgramId)!.pads[0].id;
  useDrumPadStore.getState().clearPad(padId);
  const { result } = renderHook(() => usePadContextMenu(padId, { onEdit: () => {}, onPreview: () => {} }));
  expect(click(result.current, `qa-${synthType.toLowerCase()}-${preset.id}`), `${synthType} preset is in the menu`).toBe(true);
  const pad = useDrumPadStore.getState().programs.get(currentProgramId)!.pads.find((p) => p.id === padId)!;
  return { preset, padId, sound: pad.synthConfig as InstrumentConfig };
}

describe('a preset picked from the pad menu', () => {
  it.each(FIELD)('%s: is written to %s', (synthType, field) => {
    const { preset, padId, sound } = pick(synthType);
    expect(sound[field]).toMatchObject(preset.config);
    expect(sound).toMatchObject({ id: PAD_INSTRUMENT_BASE + padId, synthType, name: expect.any(String) });
  });

  it.each(FLAT)('%s: a Tone core synth keeps its fields on the instrument itself', (synthType) => {
    const { preset, sound } = pick(synthType);
    expect(sound).toMatchObject(preset.config);
  });

  it('the pad preset browser writes the same fields', () => {
    const all = getAllPresets(buildPresetIndex()).filter((p) => p.id.startsWith('synth-'));
    for (const [synthType, field] of FIELD.filter(([t]) => t !== 'UpRoughSoftsynth')) {
      const preset = getPresetsForSynthType(synthType)[1];
      const row = all.find((p) => p.synthType === synthType && p.name === preset.name)!;
      expect((row.config as unknown as InstrumentConfig)[field], synthType).toMatchObject(preset.config);
    }
  });

  it('a preset with its own volume keeps it, from the menu and from the browser', () => {
    const { preset, sound } = pick('FormantSynth');
    expect(preset.volume).toEqual(expect.any(Number));
    expect(sound.volume).toBe(preset.volume);
    const row = getAllPresets(buildPresetIndex()).find((p) => p.synthType === 'FormantSynth' && p.id.startsWith('synth-') && p.name === preset.name)!;
    expect((row.config as unknown as InstrumentConfig).volume).toBe(preset.volume);
  });
});
