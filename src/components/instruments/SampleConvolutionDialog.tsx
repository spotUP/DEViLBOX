/** SampleConvolutionDialog - SampleEffectDialog plus the choice of impulse: the clipboard or another instrument's sample. */
import React, { useState } from 'react';
import { CustomSelect } from '@components/common/CustomSelect';
import { notify } from '@stores/useNotificationStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { ConvolutionOptions } from '@lib/audio/tailEffects';
import { SampleEffectDialog } from './SampleEffectDialog';
import { CONVOLUTION_KNOBS } from './sampleEffectKnobs';
import { decodeSampleAtOwnRate } from './hardware/decodeSampleAtOwnRate';

export interface SampleConvolutionDialogProps {
  isOpen: boolean;
  clipboard: AudioBuffer | null;
  instruments: InstrumentConfig[];
  onClose: () => void;
  onApply: (impulse: AudioBuffer, opts: ConvolutionOptions) => void;
}

const CLIPBOARD = 'clipboard';

export const SampleConvolutionDialog: React.FC<SampleConvolutionDialogProps> = ({ isOpen, clipboard, instruments, onClose, onApply }) => {
  const [chosen, setChosen] = useState('');
  const options = [
    ...(clipboard ? [{ value: CLIPBOARD, label: 'Clipboard' }] : []),
    ...instruments.filter((i) => i.sample?.url || i.sample?.audioBuffer).map((i) => ({ value: String(i.id), label: `${i.id}: ${i.name}` })),
  ];
  // The copied audio is the default; a source that went away falls back to it.
  const source = options.some((o) => o.value === chosen) ? chosen : clipboard ? CLIPBOARD : '';

  const apply = async (opts: ConvolutionOptions) => {
    const impulse = source === CLIPBOARD ? clipboard : await decodeSampleAtOwnRate(instruments.find((i) => String(i.id) === source)?.sample);
    if (!impulse) { notify.error('The impulse sample could not be read'); return; }
    onApply(impulse, opts);
  };

  return (
    <SampleEffectDialog isOpen={isOpen} title="Convolution" knobs={CONVOLUTION_KNOBS} onClose={onClose} onApply={(o) => void apply(o)} disabled={!source}>
      <CustomSelect value={source} onChange={setChosen} options={options} prefix="Impulse" zIndex={100000}
        placeholder={options.length ? 'Choose a sample' : 'Copy audio or load another sample first'}
        title="The sample whose sound shapes this one: a room recording gives a reverb"
        className="w-full bg-dark-bgTertiary border border-dark-borderLight rounded px-2 py-1 text-text-primary text-xs" />
    </SampleEffectDialog>
  );
};
