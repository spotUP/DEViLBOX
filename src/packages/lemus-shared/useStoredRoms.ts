import { useEffect, useState } from 'react';
import { loadROM } from '@engine/mame/MAMEROMStore';
import { useRomDialogStore } from '@stores/useRomDialogStore';
import type { LemusRoms } from './machine';

const NONE: readonly boolean[] = [];
/** Which of a machine's ROM files this browser keeps; looked up again when the upload dialog closes */
export function useStoredRoms(roms: LemusRoms | undefined): readonly boolean[] {
  const [stored, setStored] = useState(NONE);
  const asking = useRomDialogStore((s) => s.pendingRomRequest);
  useEffect(() => {
    if (asking || !roms) return undefined;
    let gone = false;
    void loadROM(roms.store).then((image) => {
      let at = 0;
      const there = roms.files.map(({ size }) => image?.subarray(at, at += size).some((byte) => byte !== 0) ?? false);
      if (!gone) setStored(there);
    }).catch(() => { /* no store, no ROM */ });
    return () => { gone = true; };
  }, [roms, asking]);
  return stored;
}
