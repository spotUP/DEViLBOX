/** RomNotice.tsx - says which of the user's ROM files a DMX still needs, with the button that asks for them. */
import React from 'react';
import { Button } from '@components/ui/Button';
import { showRomDialogForInstrument } from '@stores/useRomDialogStore';
import type { DmxStatus } from './OberheimDmxSynth';
import { FIRMWARES, SAMPLE_FILES } from './romFiles';

const names = (files: ReadonlyArray<{ name: string }>) => files.map((f) => f.name).join(', ');

export const RomNotice: React.FC<{ status: DmxStatus; instrumentId?: number }> = ({ status: { samples, firmware }, instrumentId }) => {
  if (samples === null || (samples && firmware)) return null;
  return (
    <div className="w-0 min-w-full flex flex-wrap items-center gap-3 p-2 rounded border border-dark-border bg-dark-bgSecondary" data-dmx-rom={samples ? 'firmware' : 'samples'}>
      <span className="flex-1 basis-40 min-w-0 text-[11px] text-text-secondary">
        {samples
          ? `The notes of the tracker and the drum buttons play. The display, the keypad, the sequencer, the metronome and the trigger inputs also need the firmware of your unit: ${names(FIRMWARES[0])} (or ${names(FIRMWARES[1])}).`
          : `The DMX is silent until you load the sample ROMs of your own unit in one .zip: ${names(SAMPLE_FILES)}. Its display and sequencer also need the firmware: ${names(FIRMWARES[0])} (or ${names(FIRMWARES[1])}).`}
      </span>
      <Button size="sm" onClick={() => { if (instrumentId !== undefined) showRomDialogForInstrument(instrumentId, 'OberheimDMX', 'asked'); }}>Load ROM Files</Button>
    </div>
  );
};
