/**
 * The line an editor shows while its instrument's ROM is missing, with the button that opens the ROM dialog.
 * The dialog itself opens only when the instrument is played or its editor is opened, and not again after Skip
 * (useRomDialogStore); this line stays, so the reason for the silence and the way to load the ROM are always there.
 * One place for every synth that needs a ROM.
 */
import React from 'react';
import { HardDrive } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { romRequestOf, showRomDialogForInstrument, useRomDialogStore } from '@stores/useRomDialogStore';
import { usePictureKeepsNothing } from '../hardware/pictureEdits';

export const RomMissingNotice: React.FC<{ instrumentId: number }> = ({ instrumentId }) => {
  const synthType = useRomDialogStore((s) => s.missingRoms[instrumentId]);
  // A drawn editor that needs the running instrument to keep an edit (DX7): its knobs turned and nothing was kept
  const pictureWaits = usePictureKeepsNothing(instrumentId);
  if (synthType === undefined) return null;
  const request = romRequestOf(instrumentId, synthType);
  if (!request) return null;
  return (
    <div data-rom-missing="" role="status" className="flex flex-wrap items-center gap-2 px-3 py-2 bg-accent-warning/10 border-b border-accent-warning/50 text-[11px] text-text-primary">
      <HardDrive size={14} className="shrink-0 text-accent-warning" />
      <span className="flex-1 min-w-[10rem]">
        {request.chipName}: the ROM is missing.{pictureWaits && ' Its picture takes no changes until the ROM is loaded.'}
      </span>
      <Button size="sm" className="[@media(pointer:coarse)]:min-h-[44px]" onClick={() => showRomDialogForInstrument(instrumentId, synthType, 'asked')}>Load ROM</Button>
    </div>
  );
};
