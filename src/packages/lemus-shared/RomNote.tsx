/** What a packaged synth lacks without the user's ROMs, and the button that loads them. Nothing once all are there. */
import React from 'react';
import { Button } from '@components/ui/Button';
import { showRomDialogForInstrument } from '@stores/useRomDialogStore';
import type { LemusRoms } from './machine';

/** The optional files, each loadable at any time: the note above goes once the machine has what it needs. */
export const ExtraRoms: React.FC<{ roms?: LemusRoms; stored: readonly boolean[]; synthType: string; instrumentId?: number }> = ({ roms, stored, synthType, instrumentId }) => {
  // Before the store has answered nothing is known to be missing
  const absent = stored.length > 0 ? roms?.files.filter((f, i) => f.extra && !stored[i]) ?? [] : [];
  if (!roms?.extras || absent.length === 0) return null;
  return (
    <Button
      size="sm" data-lemus-rom="extras" title={`Not loaded yet: ${absent.map((f) => `${f.what} (${f.file})`).join(', ')}.`}
      onClick={() => { if (instrumentId !== undefined) showRomDialogForInstrument(instrumentId, synthType, 'asked'); }}
    >
      {roms.extras.label}
    </Button>
  );
};

export const RomNote: React.FC<{ roms?: LemusRoms; stored: readonly boolean[]; synthType: string; instrumentId?: number }> = ({ roms, stored, synthType, instrumentId }) => {
  if (!roms) return null;
  const absent = roms.files.filter((f, i) => !f.extra && !stored[i]);
  if (absent.length === 0) return null;
  return (
    /* As wide as the panel and no wider: on a phone the frame scales the view to its widest line (FaceplateTouchFrame). */
    <div className="w-0 min-w-full flex flex-wrap items-center gap-3 p-2 rounded border border-dark-border bg-dark-bgSecondary" data-lemus-rom="missing">
      <span className="flex-1 basis-40 min-w-0 text-[11px] text-text-secondary">
        {roms.missing}
        {stored.some(Boolean) && ` Still missing: ${absent.map((f) => f.what).join(', ')}.`}
      </span>
      <Button size="sm" onClick={() => { if (instrumentId !== undefined) showRomDialogForInstrument(instrumentId, synthType, 'asked'); }}>
        {roms.files.length === 1 ? 'Load CPU ROM' : 'Load ROMs'}
      </Button>
    </div>
  );
};
