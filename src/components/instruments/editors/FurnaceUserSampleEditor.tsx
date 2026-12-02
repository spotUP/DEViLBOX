/**
 * The sample editor on an ADPCM voice's `userSample`. Edits flow back as a new userSample (data and
 * rate), which FurnaceEditor pushes through the same live update as a WAV load: the running chip gets
 * the new PCM and the .fur export writes it as the module's SMP2.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { SampleEditor } from '../SampleEditor';
import { isEditableModuleSample, moduleSampleToUserSample, moduleSampleWithEdit, userSampleFromWavDataUrl, userSampleToWavDataUrl } from '@engine/furnace-dispatch/userSampleWav';
import type { InstrumentConfig, SampleConfig } from '@typedefs/instrument';
import { newSampleConfig } from '@/utils/audio/sampleLoopView';
import type { FurnaceUserSample } from '@/types/instrument/furnace';
import type { FurnaceModuleSample } from '@/types/tracker';
import { useFormatStore } from '@stores/useFormatStore';

export interface FurnaceUserSampleEditorProps {
  instrumentId: number;
  sample: FurnaceUserSample;
  onChange: (sample: FurnaceUserSample) => void;
}

export const FurnaceUserSampleEditor: React.FC<FurnaceUserSampleEditorProps> = ({ instrumentId, sample, onChange }) => {
  // The beat slicer's slices and mode: a FurnaceUserSample has no field for them, so they live here
  // for as long as this editor is open. shortcut: not saved with the song, add fields to FurnaceUserSample to keep them.
  const [slicing, setSlicing] = useState<Pick<SampleConfig, 'slices' | 'sliceConfig'>>({});
  const view = useMemo(() => {
    const sampleUrl = userSampleToWavDataUrl(sample);
    return {
      id: instrumentId,
      name: sample.name,
      synthType: 'Sampler',
      parameters: { sampleUrl },
      ...(slicing.slices || slicing.sliceConfig ? { sample: { ...newSampleConfig(sampleUrl), ...slicing } } : {}),
    } as unknown as InstrumentConfig;
  }, [instrumentId, sample, slicing]);

  const onViewChange = useCallback((updates: Partial<InstrumentConfig>) => {
    const s = updates.sample;
    if (s && ('slices' in s || 'sliceConfig' in s)) setSlicing({ slices: s.slices, sliceConfig: s.sliceConfig });
    const url = (updates.parameters as Record<string, unknown> | undefined)?.sampleUrl;
    if (typeof url === 'string') onChange(userSampleFromWavDataUrl(url, sample.name));
  }, [onChange, sample.name]);

  return <SampleEditor instrument={view} onChange={onViewChange} />;
};

/**
 * The sample editor on a module sample (`useFormatStore.furnaceSamples[index]`), the one a sample-type
 * instrument points at. An edit goes through the store action, which updates the running engine and
 * the module the .fur export saves.
 */
export const FurnaceModuleSampleEditor: React.FC<{ instrumentId: number; index: number }> = ({ instrumentId, index }) => {
  const sample: FurnaceModuleSample | undefined = useFormatStore((s) => s.furnaceSamples?.[index]);
  const setSample = useFormatStore((s) => s.setFurnaceModuleSample);
  const asUser = useMemo(() => (sample && isEditableModuleSample(sample) ? moduleSampleToUserSample(sample) : null), [sample]);
  const onChange = useCallback((edited: FurnaceUserSample) => {
    if (sample) setSample(index, moduleSampleWithEdit(sample, edited));
  }, [sample, index, setSample]);
  if (!asUser) return null;
  return <FurnaceUserSampleEditor instrumentId={instrumentId} sample={asUser} onChange={onChange} />;
};
