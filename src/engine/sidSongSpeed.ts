import type { InstrumentConfig } from '@typedefs/instrument';

/** The Speed knob of the C64 SID instruments. They share one engine and one speed (shareSidSpeed), so the first counts. */
export function sidSongSpeed(instruments: readonly InstrumentConfig[]): number {
  const speed = instruments.find((i) => i.synthType === 'C64SID')?.parameters?.playbackRate;
  return typeof speed === 'number' ? speed : 1;
}

/** A Speed turned on one C64 SID instrument is the speed of all of them. Writes to a store draft. */
export function shareSidSpeed(instruments: InstrumentConfig[], edited: InstrumentConfig): void {
  const playbackRate = edited.parameters?.playbackRate;
  if (edited.synthType !== 'C64SID' || typeof playbackRate !== 'number') return;
  for (const other of instruments) {
    if (other.synthType === 'C64SID') other.parameters = { ...other.parameters, playbackRate };
  }
}
