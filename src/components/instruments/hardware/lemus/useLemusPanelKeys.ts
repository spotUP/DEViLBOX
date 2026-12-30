/**
 * useLemusPanelKeys.ts - what a panel key of a lemus machine does, for its editor and its front panel. Without the CPU ROM the note
 * keys play the instrument, as the keys of every other panel (usePanelKeys); with it the CPU reads every key (its parameter).
 */
import { useEffect, useState } from 'react';
import { hasROM } from '@engine/mame/MAMEROMStore';
import type { PackageParam as LemusParam } from '@engine/registry/SynthDescriptor';
import type { LemusMachine } from '@engine/lemus/lemusMachines';
import { lemusRomKey } from '@engine/lemus/lemusRom';
import { useRomDialogStore } from '@/stores/useRomDialogStore';
import { usePanelKeys } from '../usePanelKeys';

/** Whether this browser keeps the machine's ROM; looked up again when the upload dialog closes */
export function useLemusRomStored(machine: LemusMachine): boolean {
  const [stored, setStored] = useState(false);
  const asking = useRomDialogStore((s) => s.pendingRomRequest);
  useEffect(() => {
    if (asking) return undefined;
    let gone = false;
    void hasROM(lemusRomKey(machine)).then((has) => { if (!gone) setStored(has); }).catch(() => { /* no store, no ROM */ });
    return () => { gone = true; };
  }, [machine, asking]);
  return stored;
}

export function useLemusPanelKeys(instrumentId: number | undefined, hasRom: boolean) {
  const { down, play } = usePanelKeys(instrumentId);
  const playsNote = (p: LemusParam): p is LemusParam & { note: number } => !hasRom && p.note !== undefined;
  return {
    playsNote,
    /** The key sounds now */
    isDown: (p: LemusParam): boolean => playsNote(p) && down.has(p.note),
    /** Plays the key as a note. False: it belongs to the CPU, so its parameter is to be written. */
    press: (p: LemusParam, on: boolean): boolean => {
      if (!playsNote(p)) return false;
      play(p.note, on);
      return true;
    },
  };
}
