/**
 * The line above a drawn editor that keeps nothing yet (pictureEdits.ts) while no ROM is noted as missing: the
 * instrument is still starting, or did not start. With a missing ROM the editor's own line says both things and
 * has the Load ROM button (shared/RomMissingNotice). A start takes a moment: the line waits two seconds.
 */
import React, { useEffect, useState } from 'react';
import { Hourglass } from 'lucide-react';
import { useRomDialogStore } from '@stores/useRomDialogStore';
import { usePictureKeepsNothing } from './pictureEdits';

export const PICTURE_NOTICE_DELAY_MS = 2000;

export const PictureKeepsNothingNotice: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const waiting = usePictureKeepsNothing(instrumentId);
  const romMissing = useRomDialogStore((s) => instrumentId !== undefined && s.missingRoms[instrumentId] !== undefined);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => setLate(true), PICTURE_NOTICE_DELAY_MS);
    return () => { clearTimeout(timer); setLate(false); };
  }, [waiting]);
  if (!waiting || !late || romMissing) return null;
  return (
    <div data-picture-keeps-nothing="" role="status" className="[column-span:all] flex items-center gap-2 px-3 py-2 bg-accent-warning/10 border-b border-accent-warning/50 text-[11px] text-text-primary">
      <Hourglass size={14} className="shrink-0 text-accent-warning" />
      <span className="flex-1">The instrument has not started: this picture takes no changes until it has.</span>
    </div>
  );
};
