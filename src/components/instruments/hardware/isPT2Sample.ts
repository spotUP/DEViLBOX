import type { InstrumentConfig } from '@typedefs/instrument';

/** An 8-bit Amiga period sample (MOD): edited in the ProTracker 2 sampler screen, not FT2's. */
export const isPT2Sample = (instrument: InstrumentConfig): boolean =>
  !!instrument.metadata?.modPlayback?.usePeriodPlayback &&
  !instrument.metadata?.originalEnvelope &&
  !instrument.metadata?.panningEnvelope &&
  !instrument.metadata?.autoVibrato;
