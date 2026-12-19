/**
 * SunVoxPresetSelect - the bundled SunVox instrument library as a preset picker.
 * Picking a patch replaces this instrument's graph (same path as loading a .sunsynth file).
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { InstrumentConfig } from '@/types/instrument';
import { CustomSelect, type SelectOptions } from '@components/common/CustomSelect';
import { groupPresets, presetGroupToSelectOptions } from '@lib/presets/presetGroups';
import { listBundledSunVoxPresets, type SunVoxBundledPreset, sunvoxPatchConfigFromUrl } from '@/engine/sunvox/sunvoxPatchConfig';
import { notify } from '@stores/useNotificationStore';

export interface SunVoxPresetSelectProps {
  instrument: InstrumentConfig;
  onChange: (updates: Partial<InstrumentConfig>) => void;
}

/** Number of the latest pick per instrument: a slower download of an earlier pick must not win. */
const latestPick = new Map<number, number>();

export const SunVoxPresetSelect: React.FC<SunVoxPresetSelectProps> = ({ instrument, onChange }) => {
  const [presets, setPresets] = useState<SunVoxBundledPreset[]>([]);
  useEffect(() => {
    listBundledSunVoxPresets().then(setPresets).catch(err => notify.error(String(err instanceof Error ? err.message : err)));
  }, []);
  // Folder path "bass/Elfferich Big basses pack": first segment is the category, the rest the subcategory.
  const groups = useMemo<SelectOptions>(() => presetGroupToSelectOptions(
    groupPresets(presets, p => {
      const [head, ...rest] = p.category.split('/');
      return { category: head.charAt(0).toUpperCase() + head.slice(1), subcategory: rest.join(' / ') || undefined };
    }),
    p => ({ value: p.url, label: p.name }),
  ), [presets]);
  const current = presets.find(p => p.name === instrument.sunvox?.patchName);

  const handlePick = async (url: string) => {
    const pick = (latestPick.get(instrument.id) ?? 0) + 1;
    latestPick.set(instrument.id, pick);
    try {
      const { name, config } = await sunvoxPatchConfigFromUrl(url);
      if (latestPick.get(instrument.id) !== pick) return;
      // A module of a loaded song (SunVoxModular) shares the song's engine; its picked preset needs an own voice.
      onChange({ name, synthType: 'SunVoxSynth', sunvox: config, sunvoxModular: undefined });
    } catch (err) {
      console.error('[SunVoxPresetSelect] Preset load failed:', err);
      notify.error(`Could not load SunVox preset: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <CustomSelect
      value={current?.url ?? ''}
      onChange={url => void handlePick(url)}
      options={groups}
      placeholder={`Presets (${presets.length})`}
      className="max-w-[200px]"
    />
  );
};
