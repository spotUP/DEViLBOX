/**
 * The sample editor on an ADPCM voice's `userSample`. Edits flow back as a new userSample (data and
 * rate), which FurnaceEditor pushes through the same live update as a WAV load: the running chip gets
 * the new PCM and the .fur export writes it as the module's SMP2.
 */
import React, { useCallback, useMemo } from 'react';
import { SampleEditor } from '../SampleEditor';
import { isEditableModuleSample, moduleSampleToUserSample, moduleSampleWithEdit, userSampleToWavDataUrl, userSampleWithEdit } from '@engine/furnace-dispatch/userSampleWav';
import type { InstrumentConfig } from '@typedefs/instrument';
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
  // The beat slicer's slices and mode are saved on the sample itself (FurnaceUserSample / FurnaceModuleSample).
  // Keyed on the PCM only: a slice edit must not re-encode (and re-decode) the WAV.
  const sampleUrl = useMemo(() => userSampleToWavDataUrl({ data: sample.data, rate: sample.rate, name: sample.name }),
    [sample.data, sample.rate, sample.name]);
  const view = useMemo(() => {
    return {
      id: instrumentId,
      name: sample.name,
      synthType: 'Sampler',
      parameters: { sampleUrl },
      ...(sample.slices || sample.sliceConfig
        ? { sample: { ...newSampleConfig(sampleUrl), slices: sample.slices, sliceConfig: sample.sliceConfig } } : {}),
    } as unknown as InstrumentConfig;
  }, [instrumentId, sample, sampleUrl]);

  const onViewChange = useCallback((updates: Partial<InstrumentConfig>) => {
    const edited = userSampleWithEdit(sample, updates);
    if (edited) onChange(edited);
  }, [onChange, sample]);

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
